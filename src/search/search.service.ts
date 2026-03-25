import { Inject, Injectable, Logger } from '@nestjs/common';
import { Client } from '@elastic/elasticsearch';
import { ConfigService } from '@nestjs/config';
import { SearchDto } from './dto/search.dto';

export const ELASTIC_CLIENT = 'ELASTIC_CLIENT';

@Injectable()
export class SearchService {
	private readonly logger = new Logger(SearchService.name);
	private readonly clinicIndex: string;
	private readonly doctorIndex: string;
	private readonly branchIndex: string;

	constructor(
		@Inject(ELASTIC_CLIENT) private readonly elastic: Client,
		private readonly configService: ConfigService,
	) {
		this.clinicIndex = this.configService.get<string>('ELASTICSEARCH_CLINIC_INDEX', 'clinics');
		this.doctorIndex = this.configService.get<string>('ELASTICSEARCH_DOCTOR_INDEX', 'doctors');
		this.branchIndex = this.configService.get<string>('ELASTICSEARCH_BRANCH_INDEX', 'branches');
	}

	/**
	 * Returns a dynamic minimum_should_match based on word count:
	 * 1 word  -> '1'   (must match)
	 * 2 words -> '1'   (at least 1 must match — flexible)
	 * 3+ words -> '75%' (most words must match — precise)
	 */
	private getMinimumShouldMatch(text: string): string {
		const wordCount = text.trim().split(/\s+/).length;
		if (wordCount <= 2) return '1';
		return '75%';
	}

	async search(params: SearchDto) {
		const limit = params.limit ? Number(params.limit) : 20;
		const latitude = params.latitude !== undefined ? Number(params.latitude) : undefined;
		const longitude = params.longitude !== undefined ? Number(params.longitude) : undefined;
		const radiusKm = params.radiusKm ? Number(params.radiusKm) : 5;

		// Wrap branch search in try/catch — a missing index shouldn't kill doctor/clinic queries
		let branchSearch: { branches: any[]; branchIds: string[] } = { branches: [], branchIds: [] };
		try {
			branchSearch = await this.searchBranches(
				params,
				latitude,
				longitude,
				radiusKm,
				limit,
			);
		} catch (err) {
			// Branch index may not exist yet — log and continue
			this.logger.warn(`Branch search failed (index may not exist): ${err?.message}`);
		}

		const nearbyBranchIds = branchSearch.branchIds;

		// Only use branch IDs to filter doctors/clinics when geo search is active.
		// Without geo, the terms filter on UUID fields (auto-mapped as text) fails silently.
		const hasGeo = latitude !== undefined && longitude !== undefined;
		const branchIdsForFilter = hasGeo ? nearbyBranchIds : [];

		const doctorQuery = this.buildDoctorQuery(params, branchIdsForFilter);
		const clinicQuery = this.buildClinicQuery(params, branchIdsForFilter);

		// Search doctors and clinics independently — one missing index shouldn't break the other
		const [doctorsResult, clinicsResult] = await Promise.allSettled([
			this.elastic.search({
				index: this.doctorIndex,
				size: limit,
				query: doctorQuery,
			}),
			this.elastic.search({
				index: this.clinicIndex,
				size: limit,
				query: clinicQuery,
			}),
		]);

		const doctors = doctorsResult.status === 'fulfilled' ? doctorsResult.value : null;
		const clinics = clinicsResult.status === 'fulfilled' ? clinicsResult.value : null;

		return {
			doctors: (doctors?.hits?.hits ?? []).map((hit) => {
				const s = hit._source && typeof hit._source === 'object' ? hit._source as any : {} as any;
				return {
					id: hit._id,
					score: hit._score,
					doctorId: s.doctorId,
					doctorName: s.doctorName,
					name: s.name,
					specialization: s.specialization,
					clinicName: s.clinicName,
					clinicType: s.clinicType,
					branchWilayas: s.branchWilayas,
					primaryBranchId: s.primaryBranchId ?? null,
					primaryBranchSubdomain: s.primaryBranchSubdomain ?? null,
					isVerified: s.isVerified,
					isAvailable: s.isAvailable,
				};
			}),
			clinics: (clinics?.hits?.hits ?? []).map((hit) => {
				const s = hit._source && typeof hit._source === 'object' ? hit._source as any : {} as any;
				return {
					id: hit._id,
					score: hit._score,
					clinicId: s.clinicId,
					clinicName: s.clinicName,
					name: s.name,
					subdomain: s.subdomain,
					description: s.description,
					type: s.type,
					services: s.services,
					branchWilayas: s.branchWilayas,
					isActive: s.isActive,
				};
			}),
			branches: branchSearch.branches.map((b: any) => ({
				id: b.id,
				score: b.score,
				branchId: b.branchId,
				clinicId: b.clinicId,
				clinicName: b.clinicName,
				clinicType: b.clinicType,
				clinicSubdomain: b.clinicSubdomain,
				address: b.address,
				wilaya: b.wilaya,
				commune: b.commune,
				phoneNumber: b.phoneNumber,
				email: b.email,
				isActive: b.isActive,
				rating: b.rating,
				ratingCount: b.ratingCount,
				openDays: b.openDays,
				closedDays: b.closedDays,
				openingTime: b.openingTime,
				closingTime: b.closingTime,
				openState: b.openState,
				openStatus: b.openStatus,
				onlineBookingEnabled: b.onlineBookingEnabled,
			})),
			nearbyBranchIds,
		};
	}

	private buildDoctorQuery(params: SearchDto, branchIds: string[]) {
		const must: any[] = [];
		const filter: any[] = [];

		const searchText = params.doctorName || params.q;
		if (searchText) {
			must.push({
				multi_match: {
					query: searchText,
					fields: [
						'doctorName^3',
						'name^3',
						'specialization^2',
						'clinicName',
						'clinicType',
						'branchName',
						'branchWilayas',
					],
					type: 'best_fields',
					operator: 'or',
					minimum_should_match: this.getMinimumShouldMatch(searchText),
					fuzziness: 'AUTO',
				},
			});
		}

		if (params.clinicType) {
			filter.push({ term: { 'clinicType.keyword': params.clinicType } });
		}

		if (params.wilaya) {
			filter.push({ match: { branchWilayas: { query: params.wilaya, fuzziness: 'AUTO' } } });
		}

		if (branchIds.length > 0) {
			filter.push({ terms: { clinicBranchId: branchIds } });
		}

		return {
			bool: {
				must: must.length ? must : [{ match_all: {} }],
				filter,
			},
		};
	}

	private buildClinicQuery(params: SearchDto, branchIds: string[]) {
		const must: any[] = [];
		const filter: any[] = [];

		const searchText = params.clinicName || params.q;
		if (searchText) {
			must.push({
				multi_match: {
					query: searchText,
					fields: [
						'clinicName^3',
						'name^3',
						'description',
						'type^2',
						'services',
						'branchWilayas',
					],
					type: 'best_fields',
					operator: 'or',
					minimum_should_match: this.getMinimumShouldMatch(searchText),
					fuzziness: 'AUTO',
				},
			});
		}

		if (params.clinicType) {
			filter.push({ term: { 'type.keyword': params.clinicType } });
		}

		if (params.wilaya) {
			filter.push({ match: { branchWilayas: { query: params.wilaya, fuzziness: 'AUTO' } } });
		}

		if (branchIds.length > 0) {
			filter.push({ terms: { branchIds } });
		}

		return {
			bool: {
				must: must.length ? must : [{ match_all: {} }],
				filter,
			},
		};
	}

	private buildBranchQuery(
		params: SearchDto,
		latitude?: number,
		longitude?: number,
		radiusKm: number = 5,
	) {
		const must: any[] = [];
		const filter: any[] = [];

		const searchText = params.q || params.clinicName;
		if (searchText) {
			must.push({
				multi_match: {
					query: searchText,
					fields: [
						'clinicName^3',
						'clinicType',
						'address^2',
						'wilaya^2',
						'commune',
					],
					type: 'best_fields',
					operator: 'or',
					minimum_should_match: this.getMinimumShouldMatch(searchText),
					fuzziness: 'AUTO',
				},
			});
		}

		if (params.wilaya) {
			filter.push({ match: { wilaya: { query: params.wilaya, fuzziness: 'AUTO' } } });
		}

		if (params.clinicType) {
			filter.push({ term: { 'clinicType.keyword': params.clinicType } });
		}

		if (latitude !== undefined && longitude !== undefined) {
			filter.push({
				geo_distance: {
					distance: `${radiusKm}km`,
					location: {
						lat: latitude,
						lon: longitude,
					},
				},
			});
		}

		return {
			bool: {
				must: must.length ? must : [{ match_all: {} }],
				filter,
			},
		};
	}

	private async searchBranches(
		params: SearchDto,
		latitude?: number,
		longitude?: number,
		radiusKm: number = 5,
		limit: number = 20,
	) {
		const query = this.buildBranchQuery(params, latitude, longitude, radiusKm);
		const hasSearchQuery = !!(params.q || params.clinicName);
		const size = hasSearchQuery ? limit : Math.max(limit, 200);

		const results = await this.elastic.search({
			index: this.branchIndex,
			size,
			query,
		});

		const branches = results.hits.hits.map((hit) => {
			const source = hit._source && typeof hit._source === 'object' ? hit._source : {};
			return {
				id: hit._id,
				score: hit._score,
				...source,
			};
		});

		const branchIds = branches.map((b) => String(b.id));
		return { branches, branchIds };
	}
}
