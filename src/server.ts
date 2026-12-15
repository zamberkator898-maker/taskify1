import express from 'express';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { OAuth2Client } from 'google-auth-library';
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore, Firestore } from 'firebase-admin/firestore';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const clientId =
  process.env.GOOGLE_CLIENT_ID ||
  '269411897935-v89fm6fuou4ibgthdvavavkdl2pero17.apps.googleusercontent.com';

if (!process.env.GOOGLE_CLIENT_ID) {
  console.warn('Warning: GOOGLE_CLIENT_ID not in .env; using fallback Client ID.');
}

const googleClient = new OAuth2Client(clientId);

function initFirestore(): Firestore | null {
  try {
    let serviceAccount: Record<string, unknown> | null = null;

    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
      serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } else {
      const serviceAccountPath = path.join(process.cwd(), 'firebase-service-account.json');
      if (!fs.existsSync(serviceAccountPath)) {
        console.error('Missing firebase-service-account.json at:', serviceAccountPath);
        return null;
      }
      const raw = fs.readFileSync(serviceAccountPath, 'utf-8');
      serviceAccount = JSON.parse(raw);
    }

    if (!getApps().length) {
      initializeApp({
        credential: cert(serviceAccount as any),
      });
    }

    const firestore = getFirestore();
    console.log(
      'Connected to Firestore for project:',
      (serviceAccount as any)?.project_id || 'unknown'
    );
    return firestore;
  } catch (err: any) {
    console.error('Firebase Admin initialization error:', err?.message || err);
    return null;
  }
}

const db = initFirestore();
const tasksCollection = db ? db.collection('tasks') : null;

interface TaskItem {
  id: number;
  userEmail: string;
  text: string;
  priority: 'low' | 'medium' | 'high';
  done: boolean;
}

function getUserEmail(req: express.Request): string | null {
  const fromQuery = typeof req.query.email === 'string' ? req.query.email : '';
  const fromBody = typeof req.body?.email === 'string' ? req.body.email : '';
  const fromHeader =
    typeof req.headers['x-user-email'] === 'string' ? req.headers['x-user-email'] : '';
  const email = (fromHeader || fromBody || fromQuery).trim().toLowerCase();
  return email || null;
}

async function getUserTasks(email: string): Promise<TaskItem[]> {
  if (!tasksCollection) {
    throw new Error('Firestore is not initialized. Check firebase-service-account.json.');
  }
  const snapshot = await tasksCollection.where('userEmail', '==', email).get();
  return snapshot.docs
    .map((doc) => doc.data() as TaskItem)
    .sort((a, b) => b.id - a.id);
}

// Smoke test function: verifies Firestore write, read, update, and delete
async function runFirestoreSmokeTest(): Promise<{
  passed: boolean;
  steps: string[];
}> {
  const steps: string[] = [];

  if (!tasksCollection) {
    steps.push('FAIL: Firestore collection is not initialized (check firebase-service-account.json).');
    return { passed: false, steps };
  }
  steps.push('PASS: Firestore initialized.');

  const testDocId = `smoke_test_${Date.now()}`;
  const testDocRef = tasksCollection.doc(testDocId);
  const sampleTask: TaskItem = {
    id: Date.now(),
    userEmail: 'test@taskify.local',
    text: 'Automated Firestore smoke test task',
    priority: 'medium',
    done: false,
  };

  try {
    await testDocRef.set(sampleTask);
    steps.push('PASS: Wrote test document to Firestore.');

    const snap = await testDocRef.get();
    if (!snap.exists) {
      throw new Error('Test document was not found after writing.');
    }
    steps.push('PASS: Read test document back from Firestore.');

    await testDocRef.update({ done: true });
    const updatedSnap = await testDocRef.get();
    if (!updatedSnap.data()?.done) {
      throw new Error('Test document update did not persist.');
    }
    steps.push('PASS: Updated test document in Firestore.');

    await testDocRef.delete();
    const afterDeleteSnap = await testDocRef.get();
    if (afterDeleteSnap.exists) {
      throw new Error('Test document was not deleted.');
    }
    steps.push('PASS: Cleaned up test document from Firestore.');

    return { passed: true, steps };
  } catch (err: any) {
    try {
      await testDocRef.delete();
    } catch (_) {
      // Ignore cleanup error
    }
    steps.push(`FAIL: ${err?.message || String(err)}`);
    return { passed: false, steps };
  }
}

app.use((req, res, next) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
});

app.use(express.json());
app.use(express.static(path.join(process.cwd(), 'public')));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    firestoreConnected: Boolean(tasksCollection),
    hasClientId: Boolean(clientId),
  });
});

// Test endpoint to verify Firestore write/read/update/delete
app.get('/api/test/firestore', async (_req, res) => {
  const result = await runFirestoreSmokeTest();
  return res.status(result.passed ? 200 : 500).json(result);
});

app.post('/api/auth/google', async (req, res) => {
  try {
    const { credential } = req.body || {};
    if (!credential || typeof credential !== 'string') {
      return res.status(400).json({ error: 'Missing Google credential token.' });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });

    const payload = ticket.getPayload();
    if (!payload || !payload.email) {
      return res.status(401).json({ error: 'Invalid Google token payload.' });
    }

    return res.json({
      user: {
        email: payload.email.toLowerCase(),
        name: payload.name || payload.email,
        picture: payload.picture || '',
      },
    });
  } catch (err: any) {
    console.error('Google Auth Error:', err?.message || err);
    return res.status(401).json({ error: 'Google token verification failed.' });
  }
});

app.get('/api/tasks', async (req, res) => {
  try {
    const email = getUserEmail(req);
    if (!email) {
      return res.status(400).json({ error: 'User email is required.' });
    }
    const tasks = await getUserTasks(email);
    return res.json({ tasks });
  } catch (err: any) {
    console.error('GET /api/tasks error:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'Failed to load tasks.' });
  }
});

app.post('/api/tasks', async (req, res) => {
  try {
    if (!tasksCollection) {
      return res
        .status(500)
        .json({ error: 'Firestore is not connected. Check firebase-service-account.json.' });
    }

    const email = getUserEmail(req);
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const priority =
      req.body?.priority === 'low' || req.body?.priority === 'high' ? req.body.priority : 'medium';

    if (!email) {
      return res.status(400).json({ error: 'User email is required.' });
    }
    if (!text) {
      return res.status(400).json({ error: 'Task text is required.' });
    }

    const id = Date.now();
    const newTask: TaskItem = {
      id,
      userEmail: email,
      text,
      priority,
      done: false,
    };

    await tasksCollection.doc(String(id)).set(newTask);
    const tasks = await getUserTasks(email);
    return res.status(201).json({ task: newTask, tasks });
  } catch (err: any) {
    console.error('POST /api/tasks error:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'Failed to save task.' });
  }
});

app.patch('/api/tasks/:id', async (req, res) => {
  try {
    if (!tasksCollection) {
      return res.status(500).json({ error: 'Firestore is not connected.' });
    }

    const email = getUserEmail(req);
    const taskId = Number(req.params.id);
    if (!email || Number.isNaN(taskId)) {
      return res.status(400).json({ error: 'Valid user email and task ID are required.' });
    }

    const docRef = tasksCollection.doc(String(taskId));
    const snap = await docRef.get();
    if (!snap.exists) {
      return res.status(404).json({ error: 'Task not found.' });
    }

    const current = snap.data() as TaskItem;
    if (current.userEmail !== email) {
      return res.status(403).json({ error: 'Task does not belong to this user.' });
    }

    const nextDone = typeof req.body?.done === 'boolean' ? req.body.done : !current.done;
    await docRef.update({ done: nextDone });

    const tasks = await getUserTasks(email);
    return res.json({ task: { ...current, done: nextDone }, tasks });
  } catch (err: any) {
    console.error('PATCH /api/tasks/:id error:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'Failed to update task.' });
  }
});

app.delete('/api/tasks/:id', async (req, res) => {
  try {
    if (!tasksCollection) {
      return res.status(500).json({ error: 'Firestore is not connected.' });
    }

    const email = getUserEmail(req);
    const taskId = Number(req.params.id);
    if (!email || Number.isNaN(taskId)) {
      return res.status(400).json({ error: 'Valid user email and task ID are required.' });
    }

    const docRef = tasksCollection.doc(String(taskId));
    const snap = await docRef.get();
    if (snap.exists) {
      const current = snap.data() as TaskItem;
      if (current.userEmail === email) {
        await docRef.delete();
      }
    }

    const tasks = await getUserTasks(email);
    return res.json({ tasks });
  } catch (err: any) {
    console.error('DELETE /api/tasks/:id error:', err?.message || err);
    return res.status(500).json({ error: err?.message || 'Failed to delete task.' });
  }
});

app.use((_req, res) => {
  res.sendFile(path.join(process.cwd(), 'public', 'index.html'));
});

if (process.argv.includes('--test')) {
  runFirestoreSmokeTest().then((result) => {
    console.log('--- Taskify Firestore Smoke Test ---');
    result.steps.forEach((step) => console.log(step));
    process.exit(result.passed ? 0 : 1);
  });
} else {
  app.listen(PORT, () => {
    console.log(`Taskify server running at http://localhost:${PORT}`);
  });
}