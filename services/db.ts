import Dexie, { type EntityTable } from 'dexie';
import type {
  ProjectRecord,
  RenderedOutputRecord,
  StepRecord,
  StorageHandleRecord,
  StorageSlot,
  VideoChunkRecord,
} from './types';

class MitsukiDatabase extends Dexie {
  projects!: EntityTable<ProjectRecord, 'id'>;
  steps!: EntityTable<StepRecord, 'id'>;
  videoChunks!: EntityTable<VideoChunkRecord, 'id'>;
  renderedOutputs!: EntityTable<RenderedOutputRecord, 'projectId'>;
  storageHandles!: EntityTable<StorageHandleRecord, 'id'>;

  constructor() {
    super('MitsukiDB');
    this.version(1).stores({
      projects: 'id, createdAt, updatedAt, status',
      steps: 'id, projectId, order, timestampMs',
      videoChunks: '++id, projectId, kind, index',
      renderedOutputs: 'projectId, renderedAt',
    });
    this.version(2).stores({
      projects: 'id, createdAt, updatedAt, status',
      steps: 'id, projectId, order, timestampMs',
      videoChunks: '++id, projectId, kind, index',
      renderedOutputs: 'projectId, renderedAt',
      storageHandles: 'id, updatedAt',
    });
  }
}

export type { StorageSlot };

export const db = new MitsukiDatabase();

export async function getProjectWithSteps(projectId: string): Promise<{
  project: ProjectRecord | undefined;
  steps: StepRecord[];
}> {
  const project = await db.projects.get(projectId);
  const steps = await db.steps
    .where('projectId')
    .equals(projectId)
    .sortBy('order');
  return { project, steps };
}

export async function assembleMediaBlob(
  projectId: string,
  kind: 'video' | 'mic',
): Promise<Blob | null> {
  const chunks = await db.videoChunks
    .where('projectId')
    .equals(projectId)
    .filter((c) => c.kind === kind)
    .sortBy('index');
  if (chunks.length === 0) return null;
  const mimeType = chunks[0].blob.type || (kind === 'video' ? 'video/webm' : 'audio/webm');
  return new Blob(
    chunks.map((c) => c.blob),
    { type: mimeType },
  );
}

export async function deleteProjectCompletely(projectId: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.projects, db.steps, db.videoChunks, db.renderedOutputs],
    async () => {
      await db.projects.delete(projectId);
      await db.steps.where('projectId').equals(projectId).delete();
      await db.videoChunks.where('projectId').equals(projectId).delete();
      await db.renderedOutputs.delete(projectId);
    },
  );
}

export async function reorderProjectSteps(
  projectId: string,
  orderedStepIds: string[],
): Promise<void> {
  await db.transaction('rw', db.steps, async () => {
    for (let i = 0; i < orderedStepIds.length; i++) {
      await db.steps.update(orderedStepIds[i], { order: i + 1 });
    }
  });
  await db.projects.update(projectId, { updatedAt: Date.now() });
}
