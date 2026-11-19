import * as crypto from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { DicomAgentService } from './dicom-agent.service';
import {
  dicom_agent_command_status,
  dicom_agent_command_type,
} from 'src/common/enum/all.enum';

const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const CLINIC = '11111111-1111-4111-8111-111111111111';

/** Minimal in-memory clinic + command repositories. */
function makeService(initialConfig: Record<string, any> = {}) {
  const clinic: any = { id: CLINIC, name: 'Centre Test', facilityConfig: { ...initialConfig } };
  const commands: any[] = [];

  const clinicRepo: any = {
    findOne: async ({ where }: any) => (where.id === CLINIC ? { ...clinic, facilityConfig: { ...clinic.facilityConfig } } : null),
    // patchFacilityConfig: UPDATE ... SET facility_config = (cfg || $2) - $3
    query: async (sql: string, params: any[]) => {
      if (sql.includes('UPDATE clinic') && params?.[0] === CLINIC) {
        const set = JSON.parse(params[1]);
        const remove: string[] = params[2];
        clinic.facilityConfig = { ...clinic.facilityConfig, ...set };
        for (const k of remove) delete clinic.facilityConfig[k];
      }
      return [];
    },
    createQueryBuilder: () => {
      let hash: string;
      const qb: any = {
        where: (_: string, p: any) => {
          hash = p.hash;
          return qb;
        },
        getOne: async () =>
          clinic.facilityConfig.activationCodeHash === hash ? { ...clinic, facilityConfig: { ...clinic.facilityConfig } } : null,
      };
      return qb;
    },
  };
  const commandRepo: any = {
    update: async (where: any, patch: any) => {
      for (const c of commands) {
        if (c.clinicId === where.clinicId && (!where.type || c.type === where.type)) Object.assign(c, patch);
      }
    },
    create: (v: any) => v,
    save: async (v: any) => {
      const row = { id: crypto.randomUUID(), createdAt: new Date(), ...v };
      commands.push(row);
      return row;
    },
    find: async () => commands.filter((c) => c.status === dicom_agent_command_status.PENDING),
  };
  const none: any = {};
  const events: any = { emit: jest.fn() };
  const service = new DicomAgentService(none, none, none, clinicRepo, none, commandRepo, events, none);
  return { service, clinic, commands };
}

describe('DicomAgentService — credentials', () => {
  it('accepts the right secret and rejects a wrong one (hash compare)', async () => {
    const { service } = makeService({ dicomSecretHash: sha('s3cret') });
    await expect(service.verifyAgentSecret(CLINIC, 's3cret')).resolves.toBeDefined();
    await expect(service.verifyAgentSecret(CLINIC, 'nope')).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.verifyAgentSecret(CLINIC, '')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a malformed facility id without querying', async () => {
    const { service } = makeService({ dicomSecretHash: sha('x') });
    await expect(service.verifyAgentSecret('not-a-uuid', 'x')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('never stores the secret in clear', async () => {
    const { service, clinic } = makeService();
    const { activationCode } = await service.generateActivationCode(CLINIC);
    const boot = await service.bootstrapAgent(activationCode);
    expect(JSON.stringify(clinic.facilityConfig)).not.toContain(boot.webhookSecret);
    expect(clinic.facilityConfig.dicomSecretHash).toBe(sha(boot.webhookSecret));
  });

  it('activation code is single use and does not touch the live secret', async () => {
    const { service, clinic } = makeService({ dicomSecretHash: sha('live') });
    const { activationCode } = await service.generateActivationCode(CLINIC);
    expect(clinic.facilityConfig.dicomSecretHash).toBe(sha('live')); // running agent keeps working
    expect(clinic.facilityConfig.activationCodeHash).toBe(sha(activationCode));
    await service.bootstrapAgent(activationCode.toLowerCase()); // case-insensitive entry
    await expect(service.bootstrapAgent(activationCode)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('expired activation code is refused', async () => {
    const { service, clinic } = makeService();
    const { activationCode } = await service.generateActivationCode(CLINIC);
    clinic.facilityConfig.activationCodeExpiresAt = new Date(Date.now() - 1000).toISOString();
    await expect(service.bootstrapAgent(activationCode)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rotation: old and new secret both work until the agent uses the new one', async () => {
    const { service, clinic, commands } = makeService({ dicomSecretHash: sha('old') });
    const cmd = await service.createCommand(CLINIC, dicom_agent_command_type.ROTATE_SECRET, 'u1');
    const newSecret = cmd.payload!.newSecret;
    expect(clinic.facilityConfig.dicomPendingSecretHash).toBe(sha(newSecret));

    await expect(service.verifyAgentSecret(CLINIC, 'old')).resolves.toBeDefined();
    await expect(service.verifyAgentSecret(CLINIC, newSecret)).resolves.toBeDefined();

    // promoted: old secret now refused, command closed and secret purged from the log
    expect(clinic.facilityConfig.dicomSecretHash).toBe(sha(newSecret));
    expect(clinic.facilityConfig.dicomPendingSecretHash).toBeUndefined();
    await expect(service.verifyAgentSecret(CLINIC, 'old')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(commands[0].status).toBe(dicom_agent_command_status.DONE);
    expect(commands[0].payload).toBeNull();
  });
});

describe('DicomAgentService — status', () => {
  const { service } = makeService();
  const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

  it.each([
    [{}, 'NOT_INSTALLED'],
    [{ activationCodeHash: 'h' }, 'WAITING_ACTIVATION'],
    [{ dicomSecretHash: 'h', agentLastHeartbeatAt: ago(0.5) }, 'ONLINE'],
    [{ dicomSecretHash: 'h', agentLastHeartbeatAt: ago(5) }, 'DEGRADED'],
    [{ dicomSecretHash: 'h', agentLastHeartbeatAt: ago(30) }, 'OFFLINE'],
    [{ dicomSecretHash: 'h', agentLastHeartbeatAt: ago(0.5), agentDesiredState: 'PAUSED' }, 'PAUSED'],
    [{ dicomSecretHash: 'h', agentLastHeartbeatAt: ago(0.5), agentInfo: { orthancOk: false } }, 'DEGRADED'],
    [{ dicomSecretHash: 'h', agentLastHeartbeatAt: ago(0.5), agentInfo: { worklistApi: false } }, 'DEGRADED'],
  ])('%j -> %s', (cfg, expected) => {
    expect(service.computeStatus(cfg)).toBe(expected);
  });

  it('default AE title is a valid DICOM AE (<= 16 chars, A-Z0-9_)', () => {
    const ae = service.defaultAeTitle(CLINIC);
    expect(ae.length).toBeLessThanOrEqual(16);
    expect(ae).toMatch(/^[A-Z0-9_]+$/);
  });
});

describe('DicomAgentService — commands', () => {
  it('echo test validates host / port / AE title', async () => {
    const { service } = makeService({ dicomSecretHash: 'h', agentLastHeartbeatAt: new Date().toISOString() });
    await expect(
      service.createCommand(CLINIC, dicom_agent_command_type.ECHO_TEST, 'u', { host: '10.0.0.5; rm -rf /', port: 104, aet: 'CT' }),
    ).rejects.toThrow();
    await expect(
      service.createCommand(CLINIC, dicom_agent_command_type.ECHO_TEST, 'u', { host: '10.0.0.5', port: 70000, aet: 'CT' }),
    ).rejects.toThrow();
    const ok = await service.createCommand(CLINIC, dicom_agent_command_type.ECHO_TEST, 'u', { host: '10.0.0.5', port: 104, aet: 'ct_1' });
    expect(ok.payload).toEqual({ host: '10.0.0.5', port: 104, aet: 'CT_1' });
  });

  it('refuses live-only commands while the gateway is not responding', async () => {
    const stale = new Date(Date.now() - 10 * 60_000).toISOString();
    const { service } = makeService({ dicomSecretHash: 'h', agentLastHeartbeatAt: stale });
    await expect(service.createCommand(CLINIC, dicom_agent_command_type.RESTART, 'u')).rejects.toThrow(/not responding/);
    await expect(service.createCommand(CLINIC, dicom_agent_command_type.UPLOAD_LOGS, 'u')).rejects.toThrow(/not responding/);
    // Pause / resume are a desired state: kept even while offline.
    await expect(service.createCommand(CLINIC, dicom_agent_command_type.PAUSE, 'u')).resolves.toBeDefined();
  });

  it('refuses commands before the gateway is installed', async () => {
    const { service } = makeService();
    await expect(service.createCommand(CLINIC, dicom_agent_command_type.RESTART, 'u')).rejects.toThrow(/not installed/);
  });

  it('pause / resume set the desired state immediately', async () => {
    const { service, clinic } = makeService({ dicomSecretHash: 'h' });
    await service.createCommand(CLINIC, dicom_agent_command_type.PAUSE, 'u');
    expect(clinic.facilityConfig.agentDesiredState).toBe('PAUSED');
    await service.createCommand(CLINIC, dicom_agent_command_type.RESUME, 'u');
    expect(clinic.facilityConfig.agentDesiredState).toBe('ACTIVE');
  });
});
