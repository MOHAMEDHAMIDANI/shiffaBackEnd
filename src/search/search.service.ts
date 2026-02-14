import { Inject, Injectable } from '@nestjs/common';
import { Client } from '@elastic/elasticsearch';
import { ConfigService } from '@nestjs/config';
import { SearchDto } from './dto/search.dto';

export const ELASTIC_CLIENT = 'ELASTIC_CLIENT';

@Injectable()
export class SearchService {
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

	async search(params: SearchDto) {
		const limit = params.limit ? Number(params.limit) : 20;
		const latitude = params.latitude !== undefined ? Number(params.latitude) : undefined;
		const longitude = params.longitude !== undefined ? Number(params.longitude) : undefined;
		const radiusKm = params.radiusKm ? Number(params.radiusKm) : 5;

		const branchSearch = await this.searchBranches(
			params,
			latitude,
			longitude,
			radiusKm,
			limit,
		);

		const nearbyBranchIds = branchSearch.branchIds;

		const doctorQuery = this.buildDoctorQuery(params, nearbyBranchIds);
		const clinicQuery = this.buildClinicQuery(params, nearbyBranchIds);

		const [doctors, clinics] = await Promise.all([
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

		return {
			doctors: doctors.hits.hits.map((hit) => {
				const source = hit._source && typeof hit._source === 'object' ? hit._source : {};
				return {
					id: hit._id,
					score: hit._score,
					...source,
				};
			}),
			clinics: clinics.hits.hits.map((hit) => {
				const source = hit._source && typeof hit._source === 'object' ? hit._source : {};
				return {
					id: hit._id,
					score: hit._score,
					...source,
				};
			}),
			branches: branchSearch.branches,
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
					operator: 'and',
				},
			});
		}

		if (params.clinicType) {
			filter.push({ term: { 'clinicType.keyword': params.clinicType } });
		}

		if (params.wilaya) {
			filter.push({ term: { 'branchWilayas.keyword': params.wilaya } });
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
					operator: 'and',
				},
			});
		}

		if (params.clinicType) {
			filter.push({ term: { 'type.keyword': params.clinicType } });
		}

		if (params.wilaya) {
			filter.push({ term: { 'branchWilayas.keyword': params.wilaya } });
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
						'address^2',
						'clinicName^2',
						'wilaya',
						'commune',
						'email',
						'phoneNumber',
					],
					type: 'best_fields',
					operator: 'and',
				},
			});
		}

		if (params.wilaya) {
			filter.push({ term: { 'wilaya.keyword': params.wilaya } });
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
		const size = Math.max(limit, 200);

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
