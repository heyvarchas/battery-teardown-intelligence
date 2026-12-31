import cors from 'cors';
import express, { type Express } from 'express';

import { env } from './config/env.js';
import { createAttachAuthMiddleware } from './middleware/auth.js';
import { createCsrfProtectionMiddleware } from './middleware/csrf.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createObservabilityMiddleware } from './middleware/observability.js';
import { createSecurityHeadersMiddleware } from './middleware/securityHeaders.js';
import { MetricsRegistry } from './observability/metrics.js';
import {
  defaultAnalyticsRepository,
  type AnalyticsRepository,
} from './repositories/analyticsRepository.js';
import {
  defaultAuditRepository,
  defaultAuthRepository,
  type AuditRepository,
  type AuthRepository,
} from './repositories/authRepository.js';
import {
  defaultBatteryRepository,
  type BatteryRepository,
} from './repositories/batteryRepository.js';
import {
  defaultEvidenceRepository,
  type EvidenceRepository,
} from './repositories/evidenceRepository.js';
import {
  defaultIncidentRepository,
  type IncidentRepository,
} from './repositories/incidentRepository.js';
import {
  defaultNotificationRepository,
  type NotificationRepository,
} from './repositories/notificationRepository.js';
import {
  defaultOrganizationRepository,
  type OrganizationRepository,
} from './repositories/organizationRepository.js';
import {
  defaultProcedureRepository,
  type ProcedureRepository,
} from './repositories/procedureRepository.js';
import {
  defaultSessionRepository,
  type SessionRepository,
} from './repositories/sessionRepository.js';
import { createAdminRouter } from './routes/admin.js';
import { createAnalyticsRouter } from './routes/analytics.js';
import { createAuthRouter } from './routes/auth.js';
import { createBatteriesRouter } from './routes/batteries.js';
import { createEvidenceRouter } from './routes/evidence.js';
import { createHealthRouter } from './routes/health.js';
import { createIncidentsRouter } from './routes/incidents.js';
import { createNotificationsRouter } from './routes/notifications.js';
import { createOrganizationsRouter } from './routes/organizations.js';
import { createPlatformRouter } from './routes/platform.js';
import { createProceduresRouter } from './routes/procedures.js';
import { createSessionsRouter } from './routes/sessions.js';
import { NotificationService } from './services/notificationService.js';
import { defaultEvidenceStorage, type EvidenceStorage } from './storage/evidenceStorage.js';

export interface CreateAppOptions {
  batteryRepository?: BatteryRepository;
  authRepository?: AuthRepository;
  organizationRepository?: OrganizationRepository;
  auditRepository?: AuditRepository;
  procedureRepository?: ProcedureRepository;
  sessionRepository?: SessionRepository;
  incidentRepository?: IncidentRepository;
  analyticsRepository?: AnalyticsRepository;
  evidenceRepository?: EvidenceRepository;
  notificationRepository?: NotificationRepository;
  notificationService?: NotificationService;
  evidenceStorage?: EvidenceStorage;
  maxEvidenceUploadBytes?: number;
  now?: () => Date;
  sessionTtlMs?: number;
  authSecret?: string;
  corsOrigins?: string[];
  allowFirstUserBootstrap?: boolean;
  allowPublicRegistration?: boolean;
  rateLimitAuthWindowMs?: number;
  rateLimitAuthMax?: number;
  checkDatabase?: () => Promise<boolean>;
  checkStorage?: () => Promise<boolean>;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const app = express();
  const metrics = new MetricsRegistry();
  const batteryRepository = options.batteryRepository ?? defaultBatteryRepository;
  const authRepository = options.authRepository ?? defaultAuthRepository;
  const organizationRepository = options.organizationRepository ?? defaultOrganizationRepository;
  const auditRepository = options.auditRepository ?? defaultAuditRepository;
  const procedureRepository = options.procedureRepository ?? defaultProcedureRepository;
  const sessionRepository = options.sessionRepository ?? defaultSessionRepository;
  const incidentRepository = options.incidentRepository ?? defaultIncidentRepository;
  const analyticsRepository = options.analyticsRepository ?? defaultAnalyticsRepository;
  const evidenceRepository = options.evidenceRepository ?? defaultEvidenceRepository;
  const notificationRepository = options.notificationRepository ?? defaultNotificationRepository;
  const notificationService =
    options.notificationService ?? new NotificationService(notificationRepository);
  const evidenceStorage = options.evidenceStorage ?? defaultEvidenceStorage;
  const allowedCorsOrigins = options.corsOrigins ?? env.corsOrigins;

  app.disable('x-powered-by');
  if (env.trustProxy !== false) {
    app.set('trust proxy', env.trustProxy);
  }

  app.use(createObservabilityMiddleware(metrics));
  app.use(createSecurityHeadersMiddleware());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) {
          callback(null, true);
          return;
        }
        const normalized = origin.replace(/\/+$/, '');
        if (allowedCorsOrigins.includes(normalized)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );
  app.use(
    createCsrfProtectionMiddleware({
      allowedOrigins: allowedCorsOrigins,
      metrics,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use(
    createAttachAuthMiddleware(authRepository, {
      now: options.now,
      authSecret: options.authSecret,
    }),
  );

  app.use(
    '/api/health',
    createHealthRouter({
      checkDatabase: options.checkDatabase,
      checkStorage: options.checkStorage,
    }),
  );
  app.use(
    '/api/auth',
    createAuthRouter({
      authRepository,
      organizationRepository,
      auditRepository,
      now: options.now,
      sessionTtlMs: options.sessionTtlMs,
      authSecret: options.authSecret,
      allowFirstUserBootstrap: options.allowFirstUserBootstrap,
      allowPublicRegistration: options.allowPublicRegistration,
      rateLimitWindowMs: options.rateLimitAuthWindowMs,
      rateLimitMax: options.rateLimitAuthMax,
    }),
  );
  app.use(
    '/api/organizations',
    createOrganizationsRouter({
      authRepository,
      organizationRepository,
      auditRepository,
      notificationService,
      now: options.now,
      authSecret: options.authSecret,
      rateLimitWindowMs: options.rateLimitAuthWindowMs,
      rateLimitMax: options.rateLimitAuthMax,
    }),
  );
  app.use(
    '/api/platform',
    createPlatformRouter({
      authRepository,
      organizationRepository,
      auditRepository,
      metrics,
      now: options.now,
    }),
  );
  app.use('/api/admin', createAdminRouter({ authRepository, auditRepository }));
  app.use('/api/batteries', createBatteriesRouter(batteryRepository, auditRepository));
  app.use(
    '/api/procedures',
    createProceduresRouter({
      procedureRepository,
      auditRepository,
      notificationService,
      now: options.now,
    }),
  );
  app.use(
    '/api/sessions',
    createSessionsRouter({
      sessionRepository,
      auditRepository,
      notificationService,
      now: options.now,
    }),
  );
  app.use(
    '/api/incidents',
    createIncidentsRouter({
      incidentRepository,
      auditRepository,
      notificationService,
      now: options.now,
    }),
  );
  app.use(
    '/api/notifications',
    createNotificationsRouter({
      notificationRepository,
      incidentRepository,
      procedureRepository,
      sessionRepository,
      auditRepository,
      now: options.now,
    }),
  );
  app.use(
    '/api/analytics',
    createAnalyticsRouter({
      analyticsRepository,
      now: options.now,
    }),
  );
  app.use(
    '/api/evidence',
    createEvidenceRouter({
      evidenceRepository,
      evidenceStorage,
      auditRepository,
      maxUploadBytes: options.maxEvidenceUploadBytes,
      now: options.now,
    }),
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
