// Firebase Admin SDK handles. On Cloud Run the service account is picked up
// automatically; locally the emulator env vars in .env.dev take over.

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './config.js';

const app = initializeApp({ projectId: config.projectId || undefined });

export const auth = getAuth(app);
export const db = getFirestore(app);
db.settings({ ignoreUndefinedProperties: true });
