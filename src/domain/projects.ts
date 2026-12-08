import { createUuid, type TideDatabase } from '../db/dexie';
import { STAGE_SWATCHES, type Project, type ProjectNode } from '../types/models';

export const MAX_PROJECT_TREE_DEPTH = 32;

export async function createProject(
  db: TideDatabase,
  title: string,
  color?: string
): Promise<Project> {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('Tên dự án không được để trống.');
  const existingCount = await db.projects.filter((p) => p.deletedAt === null).count();
  const now = new Date().toISOString();
  const project: Project = {
    id: createUuid(),
    title: trimmed,
    color: color ?? STAGE_SWATCHES[(existingCount + 2) % STAGE_SWATCHES.length] ?? '#1d8a99',
    orbitAngle: (existingCount * 67) % 360,
    serverVersion: 0,
    commitSeq: 0,
    localRev: 1,
    lastOpId: null,
    deletedAt: null,
    deleteBatchId: null,
    updatedAt: now,
  };
  await db.projects.put(project);
  return project;
}

export async function createProjectNode(
  db: TideDatabase,
  projectId: string,
  parentId: string | null,
  title: string
): Promise<ProjectNode> {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('Tên nhánh không được để trống.');

  return db.transaction('rw', [db.projects, db.projectNodes], async () => {
    const project = await db.projects.get(projectId);
    if (!project || project.deletedAt !== null) {
      throw new Error('Dự án không tồn tại.');
    }

    const activeNodes = await db.projectNodes
      .where('projectId')
      .equals(projectId)
      .and((n) => n.deletedAt === null)
      .toArray();

    let baseX = 270;
    let baseY = 0;

    if (parentId) {
      const parent = activeNodes.find((n) => n.id === parentId);
      if (!parent) throw new Error('Nhánh cha không tồn tại trong dự án này.');

      // Enforce max depth <= 32
      let depth = 1;
      let curr: ProjectNode | undefined = parent;
      while (curr?.parentId) {
        depth++;
        if (depth >= MAX_PROJECT_TREE_DEPTH) {
          throw new Error(`Không thể vượt quá độ sâu tối đa ${MAX_PROJECT_TREE_DEPTH} cấp.`);
        }
        curr = activeNodes.find((n) => n.id === curr?.parentId);
      }

      const siblings = activeNodes.filter((n) => n.parentId === parentId);
      const side = parent.x < 0 ? -1 : 1;
      baseX = parent.x + side * 250;
      const slot =
        siblings.length === 0
          ? 0
          : (siblings.length % 2 === 1 ? 1 : -1) * Math.ceil(siblings.length / 2);
      baseY = parent.y + slot * 96;
    } else {
      const topSiblings = activeNodes.filter((n) => n.parentId === null);
      const side = topSiblings.length % 2 === 0 ? 1 : -1;
      const sideCount = Math.floor(topSiblings.length / 2);
      baseX = side * 270;
      baseY = (sideCount === 0 ? 0 : (sideCount % 2 === 1 ? 1 : -1) * Math.ceil(sideCount / 2)) * 110;
    }

    const now = new Date().toISOString();
    const node: ProjectNode = {
      id: createUuid(),
      projectId,
      parentId,
      title: trimmed,
      richNote: '',
      x: baseX,
      y: baseY,
      isTodo: false,
      completed: false,
      serverVersion: 0,
      commitSeq: 0,
      localRev: 1,
      lastOpId: null,
      deletedAt: null,
      deleteBatchId: null,
      updatedAt: now,
    };
    await db.projectNodes.put(node);
    return node;
  });
}

/**
 * Reparents a node inside the SAME project while enforcing:
 * - No self-parenting (`newParentId === nodeId`)
 * - No multi-node cycles (`A -> B -> C -> A`)
 * - Parent must belong to the same project and be active
 * - Resulting subtree depth <= 32
 */
export async function reparentProjectNode(
  db: TideDatabase,
  nodeId: string,
  newParentId: string | null
): Promise<ProjectNode> {
  if (newParentId === nodeId) {
    throw new Error('Không thể chọn chính nhánh này làm nhánh cha.');
  }

  return db.transaction('rw', db.projectNodes, async () => {
    const node = await db.projectNodes.get(nodeId);
    if (!node || node.deletedAt !== null) {
      throw new Error('Nhánh không tồn tại.');
    }

    const activeNodes = await db.projectNodes
      .where('projectId')
      .equals(node.projectId)
      .and((n) => n.deletedAt === null)
      .toArray();
    const byId = new Map(activeNodes.map((n) => [n.id, n]));

    if (newParentId !== null) {
      const targetParent = byId.get(newParentId);
      if (!targetParent) {
        throw new Error('Nhánh cha đích không thuộc cùng dự án hoặc đã bị xóa.');
      }

      // Compute height of nodeId's active subtree to enforce total depth <= MAX_PROJECT_TREE_DEPTH
      const childrenByParent = new Map<string, string[]>();
      for (const n of activeNodes) {
        if (n.parentId) {
          const list = childrenByParent.get(n.parentId) ?? [];
          list.push(n.id);
          childrenByParent.set(n.parentId, list);
        }
      }
      let maxSubtreeLevels = 1;
      const stack: { id: string; level: number }[] = [{ id: nodeId, level: 1 }];
      const seen = new Set<string>([nodeId]);
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (cur.level > maxSubtreeLevels) maxSubtreeLevels = cur.level;
        for (const childId of childrenByParent.get(cur.id) ?? []) {
          if (!seen.has(childId)) {
            seen.add(childId);
            stack.push({ id: childId, level: cur.level + 1 });
          }
        }
      }

      // Walk ancestors from newParentId up to root to detect cycles!
      let ancestorDepth = 1;
      let curr: ProjectNode | undefined = targetParent;
      while (curr) {
        if (curr.id === nodeId) {
          throw new Error('Phát hiện chu trình: không thể chuyển nhánh cha xuống dưới nhánh con của chính nó.');
        }
        if (ancestorDepth + maxSubtreeLevels > MAX_PROJECT_TREE_DEPTH) {
          throw new Error(`Vượt quá độ sâu tối đa ${MAX_PROJECT_TREE_DEPTH} cấp.`);
        }
        if (curr.parentId) {
          ancestorDepth++;
          curr = byId.get(curr.parentId);
        } else {
          break;
        }
      }
    }

    const updated: ProjectNode = {
      ...node,
      parentId: newParentId,
      localRev: node.localRev + 1,
      updatedAt: new Date().toISOString(),
    };
    await db.projectNodes.put(updated);
    return updated;
  });
}
