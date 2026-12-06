// Firebase Admin SDK handles. On Cloud Run the service account is picked up
// automatically; locally the emulator env vars in .env.dev take over.

import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { config } from './config.js';

const app = initializeApp({ projectId: config.projectId || undefined });

export const auth = getAuth(app);
export const db = getFirestore(app);
db.settings({ ignoreUndefinedProperties: true });

/**
 * The private bucket that holds everything people upload or that we copy in:
 * show fliers, banners, album covers. Null when uploads are turned off.
 * (The setting is still called FLIER_BUCKET, after its first tenant.)
 */
export const uploadsBucket = config.flierBucket ? getStorage(app).bucket(config.flierBucket) : null;
