const crypto = require('crypto');
const mongoose = require('mongoose');
const Syllabus = require('../models/Syllabus');
const SyllabusNode = require('../models/SyllabusNode');
const GlobalExam = require('../models/GlobalExam');
const ApiError = require('../../utils/ApiError');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeNode(doc) {
  return {
    id: doc._id.toString(),
    nodeId: doc.nodeId,
    parentId: doc.parent ? doc.parent.toString() : null,
    depth: doc.depth || 0,
    order: doc.order || 0,
    title: doc.title,
    label: doc.label || '',
    code: doc.code || '',
    description: doc.description || '',
    sourceNodeId: doc.sourceNodeId || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function buildNestedTree(flatNodes) {
  const byId = new Map();
  const roots = [];
  for (const n of flatNodes) {
    byId.set(n.id, { ...n, children: [] });
  }
  for (const n of flatNodes) {
    const wrapped = byId.get(n.id);
    if (n.parentId && byId.has(n.parentId)) {
      byId.get(n.parentId).children.push(wrapped);
    } else {
      roots.push(wrapped);
    }
  }
  const sortBranch = (arr) => {
    arr.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));
    for (const item of arr) {
      if (item.children.length) sortBranch(item.children);
    }
  };
  sortBranch(roots);
  return roots;
}

async function resolveNodeInSyllabus(syllabusId, identifier) {
  if (!identifier) {
    throw new ApiError(400, 'Node identifier is required.');
  }
  const query = { syllabus: syllabusId };
  if (mongoose.Types.ObjectId.isValid(identifier) && /^[0-9a-fA-F]{24}$/.test(String(identifier))) {
    query.$or = [{ _id: identifier }, { nodeId: String(identifier) }];
  } else {
    query.nodeId = String(identifier);
  }
  const node = await SyllabusNode.findOne(query);
  if (!node) {
    throw new ApiError(404, 'Syllabus node not found in this syllabus.', { code: 'NODE_NOT_FOUND' });
  }
  return node;
}

async function assertSiblingTitleUnique(syllabusId, parentId, title, excludeId = null) {
  const trimmed = String(title || '').trim();
  const titleLower = trimmed.toLowerCase();
  const filter = {
    syllabus: syllabusId,
    parent: parentId || null,
    titleLower,
  };
  if (excludeId) {
    filter._id = { $ne: excludeId };
  }
  const duplicate = await SyllabusNode.findOne(filter).select('_id title').lean();
  if (duplicate) {
    throw new ApiError(
      409,
      `Another item named "${trimmed}" already exists at this level. Choose a distinct name or move it elsewhere.`,
      { code: 'SIBLING_DUPLICATE', details: { fields: { title: 'Duplicate name at this level.' } } }
    );
  }
}

async function normalizeSiblingOrders(syllabusId, parentId, orderedIds = null) {
  if (Array.isArray(orderedIds)) {
    if (!orderedIds.length) return;
    const ops = orderedIds.map((id, idx) => ({
      updateOne: {
        filter: { _id: id, syllabus: syllabusId },
        update: { $set: { order: idx } },
      },
    }));
    await SyllabusNode.bulkWrite(ops);
    return;
  }

  const siblings = await SyllabusNode.find({
    syllabus: syllabusId,
    parent: parentId || null,
  })
    .sort({ order: 1, createdAt: 1 })
    .select('_id order')
    .lean();

  const ops = [];
  siblings.forEach((sib, idx) => {
    if (sib.order !== idx) {
      ops.push({
        updateOne: {
          filter: { _id: sib._id },
          update: { $set: { order: idx } },
        },
      });
    }
  });
  if (ops.length) await SyllabusNode.bulkWrite(ops);
}

async function markSyllabusModified(syllabus, { bumpVersion = true } = {}) {
  const updates = {};
  if (syllabus.ownerType === 'organization') {
    updates.isCustomized = true;
  }
  if (bumpVersion) {
    updates.version = (syllabus.version || 1) + 1;
  }
  if (Object.keys(updates).length === 0) return syllabus;

  const updated = await Syllabus.findByIdAndUpdate(
    syllabus._id,
    { $set: updates },
    { new: true }
  );

  // Keep GlobalExam.syllabusVersion in sync so orgs know a newer template exists
  // WITHOUT ever modifying or overwriting any organization syllabus copy!
  if (updated && updated.ownerType === 'global' && updated.globalExam && bumpVersion) {
    await GlobalExam.findByIdAndUpdate(updated.globalExam, {
      $set: { syllabusVersion: updated.version },
    });
  }

  return updated || syllabus;
}

async function getTreePayload(syllabusDoc) {
  const rawNodes = await SyllabusNode.find({ syllabus: syllabusDoc._id })
    .sort({ depth: 1, order: 1, createdAt: 1 })
    .lean();

  const flatNodes = rawNodes.map(serializeNode);
  const tree = buildNestedTree(flatNodes);
  let maxDepth = 0;
  let rootCount = 0;
  for (const n of flatNodes) {
    if (!n.parentId) rootCount += 1;
    if (n.depth + 1 > maxDepth) maxDepth = n.depth + 1;
  }

  // Keep denormalized summary fields in sync without blocking response
  if (
    syllabusDoc.nodeCount !== flatNodes.length ||
    syllabusDoc.rootCount !== rootCount ||
    syllabusDoc.maxDepth !== maxDepth
  ) {
    Syllabus.updateOne(
      { _id: syllabusDoc._id },
      { $set: { nodeCount: flatNodes.length, rootCount, maxDepth } }
    ).catch(() => {});
  }

  // Linked global template info for org syllabi (read-only comparison, never auto-overwrites!)
  let templateInfo = null;
  if (syllabusDoc.ownerType === 'organization' && syllabusDoc.sourceSyllabus) {
    const src = await Syllabus.findById(syllabusDoc.sourceSyllabus)
      .select('title version updatedAt')
      .lean();
    if (src) {
      templateInfo = {
        id: src._id.toString(),
        title: src.title,
        latestVersion: src.version || 1,
        importedFromVersion: syllabusDoc.importedFromVersion || 1,
        hasUpdate: (src.version || 1) > (syllabusDoc.importedFromVersion || 1),
      };
    }
  }

  return {
    syllabus: {
      id: syllabusDoc._id.toString(),
      ownerType: syllabusDoc.ownerType,
      title: syllabusDoc.title,
      description: syllabusDoc.description || '',
      status: syllabusDoc.status,
      version: syllabusDoc.version || 1,
      isCustomized: Boolean(syllabusDoc.isCustomized),
      globalExamId: syllabusDoc.globalExam ? syllabusDoc.globalExam.toString() : null,
      sourceSyllabusId: syllabusDoc.sourceSyllabus ? syllabusDoc.sourceSyllabus.toString() : null,
      importedFromVersion: syllabusDoc.importedFromVersion || null,
      updatedAt: syllabusDoc.updatedAt,
      templateInfo,
    },
    stats: {
      nodeCount: flatNodes.length,
      rootCount,
      maxDepth,
    },
    nodes: flatNodes,
    tree,
  };
}

async function addNode(syllabus, data) {
  let parentNode = null;
  if (data.parentId) {
    parentNode = await SyllabusNode.findOne({
      _id: data.parentId,
      syllabus: syllabus._id,
    });
    if (!parentNode) {
      throw new ApiError(400, 'Selected parent node does not exist in this syllabus.', {
        code: 'INVALID_PARENT',
      });
    }
  }

  await assertSiblingTitleUnique(syllabus._id, parentNode ? parentNode._id : null, data.title);

  const siblings = await SyllabusNode.find({
    syllabus: syllabus._id,
    parent: parentNode ? parentNode._id : null,
  })
    .sort({ order: 1, createdAt: 1 })
    .select('_id')
    .lean();

  const ancestors = parentNode ? [...parentNode.ancestors, parentNode._id] : [];
  const depth = ancestors.length;
  const insertAt =
    typeof data.order === 'number'
      ? Math.max(0, Math.min(data.order, siblings.length))
      : siblings.length;

  const created = await SyllabusNode.create({
    nodeId: crypto.randomUUID(),
    syllabus: syllabus._id,
    ownerType: syllabus.ownerType,
    organization: syllabus.ownerType === 'organization' ? syllabus.organization : null,
    parent: parentNode ? parentNode._id : null,
    ancestors,
    depth,
    order: insertAt,
    title: data.title.trim(),
    label: (data.label || '').trim(),
    code: (data.code || '').trim(),
    description: (data.description || '').trim(),
    sourceNodeId: null,
  });

  const orderedIds = siblings.map((s) => s._id);
  orderedIds.splice(insertAt, 0, created._id);
  await normalizeSiblingOrders(syllabus._id, parentNode ? parentNode._id : null, orderedIds);

  const updatedSyllabus = await markSyllabusModified(syllabus, { bumpVersion: true });
  const treeData = await getTreePayload(updatedSyllabus);
  return {
    node: serializeNode(created.toObject()),
    syllabusVersion: updatedSyllabus.version,
    isCustomized: Boolean(updatedSyllabus.isCustomized),
    treeData,
  };
}

async function updateNode(syllabus, identifier, patch) {
  const node = await resolveNodeInSyllabus(syllabus._id, identifier);

  if (patch.title !== undefined && patch.title.trim().toLowerCase() !== node.title.toLowerCase()) {
    await assertSiblingTitleUnique(syllabus._id, node.parent, patch.title, node._id);
    node.title = patch.title.trim();
  } else if (patch.title !== undefined) {
    node.title = patch.title.trim();
  }

  if (patch.label !== undefined) node.label = patch.label.trim();
  if (patch.code !== undefined) node.code = patch.code.trim();
  if (patch.description !== undefined) node.description = patch.description.trim();

  // Immutable nodeId and sourceNodeId remain untouched!
  await node.save();
  const updatedSyllabus = await markSyllabusModified(syllabus, { bumpVersion: true });
  const treeData = await getTreePayload(updatedSyllabus);

  return {
    node: serializeNode(node.toObject()),
    syllabusVersion: updatedSyllabus.version,
    isCustomized: Boolean(updatedSyllabus.isCustomized),
    treeData,
  };
}

async function moveNode(syllabus, identifier, { newParentId = null, newOrder = 0 }) {
  const node = await resolveNodeInSyllabus(syllabus._id, identifier);
  const oldParentId = node.parent ? node.parent.toString() : null;
  let newParentDoc = null;

  if (newParentId) {
    if (String(newParentId) === node._id.toString() || String(newParentId) === node.nodeId) {
      throw new ApiError(400, 'A node cannot be moved inside itself.', {
        code: 'CANNOT_MOVE_INTO_SELF',
      });
    }
    newParentDoc = await SyllabusNode.findOne({
      _id: newParentId,
      syllabus: syllabus._id,
    });
    if (!newParentDoc) {
      throw new ApiError(400, 'Destination parent node does not exist in this syllabus.', {
        code: 'INVALID_PARENT',
      });
    }
    // O(1) circular nesting prevention via materialized ancestors[]
    if (newParentDoc.ancestors.some((ancId) => ancId.toString() === node._id.toString())) {
      throw new ApiError(
        400,
        'Cannot move a node into one of its own descendants (circular nesting is not allowed).',
        { code: 'CIRCULAR_NESTING' }
      );
    }
  }

  const targetParentKey = newParentDoc ? newParentDoc._id.toString() : null;
  const changingParent = oldParentId !== targetParentKey;

  if (changingParent) {
    await assertSiblingTitleUnique(
      syllabus._id,
      newParentDoc ? newParentDoc._id : null,
      node.title,
      node._id
    );
  }

  // Update node's parent, ancestors, and depth, then cascade to entire subtree!
  const newAncestors = newParentDoc ? [...newParentDoc.ancestors, newParentDoc._id] : [];
  const newDepth = newAncestors.length;
  const oldPrefixLen = node.ancestors.length + 1;

  if (changingParent) {
    const descendants = await SyllabusNode.find({
      syllabus: syllabus._id,
      ancestors: node._id,
    })
      .select('_id ancestors')
      .lean();

    node.parent = newParentDoc ? newParentDoc._id : null;
    node.ancestors = newAncestors;
    node.depth = newDepth;
    await node.save();

    if (descendants.length > 0) {
      const ops = descendants.map((desc) => {
        const suffix = desc.ancestors.slice(oldPrefixLen);
        const updatedAncestors = [...newAncestors, node._id, ...suffix];
        return {
          updateOne: {
            filter: { _id: desc._id, syllabus: syllabus._id },
            update: {
              $set: {
                ancestors: updatedAncestors,
                depth: updatedAncestors.length,
              },
            },
          },
        };
      });
      await SyllabusNode.bulkWrite(ops);
    }
  }

  // Reorder cleanly within destination parent siblings
  const destSiblings = await SyllabusNode.find({
    syllabus: syllabus._id,
    parent: newParentDoc ? newParentDoc._id : null,
    _id: { $ne: node._id },
  })
    .sort({ order: 1, createdAt: 1 })
    .select('_id')
    .lean();

  const clampedOrder = Math.max(0, Math.min(Number(newOrder) || 0, destSiblings.length));
  const destOrderedIds = destSiblings.map((s) => s._id);
  destOrderedIds.splice(clampedOrder, 0, node._id);
  await normalizeSiblingOrders(
    syllabus._id,
    newParentDoc ? newParentDoc._id : null,
    destOrderedIds
  );

  if (changingParent) {
    await normalizeSiblingOrders(syllabus._id, oldParentId);
  }

  const updatedSyllabus = await markSyllabusModified(syllabus, { bumpVersion: true });
  const [freshNode, treeData] = await Promise.all([
    SyllabusNode.findById(node._id).lean(),
    getTreePayload(updatedSyllabus),
  ]);
  return {
    node: serializeNode(freshNode),
    syllabusVersion: updatedSyllabus.version,
    isCustomized: Boolean(updatedSyllabus.isCustomized),
    treeData,
  };
}

/**
 * Checks structural and cross-template dependencies before deleting/modifying a node.
 * Designed so future Question/Exam references can plug in cleanly here.
 */
async function getNodeDependencies(syllabus, identifier) {
  const node = await resolveNodeInSyllabus(syllabus._id, identifier);
  // Lazy require to avoid circular module dependency
  const Question = require('../../questions/models/Question');

  const [childCount, descendantCount, linkedOrgNodeCount, linkedQuestionCount] = await Promise.all([
    SyllabusNode.countDocuments({ syllabus: syllabus._id, parent: node._id }),
    SyllabusNode.countDocuments({ syllabus: syllabus._id, ancestors: node._id }),
    syllabus.ownerType === 'global'
      ? SyllabusNode.countDocuments({ ownerType: 'organization', sourceNodeId: node.nodeId })
      : Promise.resolve(0),
    Question.countDocuments({ syllabusNodes: node._id, status: { $ne: 'archived' } }),
  ]);

  const warnings = [];
  if (descendantCount > 0) {
    warnings.push(
      `This item contains ${descendantCount} nested descendant item${descendantCount === 1 ? '' : 's'} (${childCount} direct child${childCount === 1 ? '' : 'ren'}).`
    );
  }
  if (linkedOrgNodeCount > 0) {
    warnings.push(
      `${linkedOrgNodeCount} organization syllabus node${linkedOrgNodeCount === 1 ? '' : 's'} imported this template item. Deleting it here will NOT remove or overwrite organization copies.`
    );
  }
  if (linkedQuestionCount > 0) {
    warnings.push(
      `${linkedQuestionCount} question${linkedQuestionCount === 1 ? ' is' : 's are'} tagged to this syllabus item. Deleting it will unlink those questions from this node.`
    );
  }

  return {
    id: node._id.toString(),
    nodeId: node.nodeId,
    title: node.title,
    childCount,
    descendantCount,
    linkedOrgNodeCount,
    linkedQuestionCount,
    hasDependencies: descendantCount > 0 || linkedOrgNodeCount > 0 || linkedQuestionCount > 0,
    warnings,
  };
}

async function deleteNode(syllabus, identifier, { deleteChildren = false } = {}) {
  const node = await resolveNodeInSyllabus(syllabus._id, identifier);
  const [childCount, descendantCount, linkedOrgNodeCount] = await Promise.all([
    SyllabusNode.countDocuments({ syllabus: syllabus._id, parent: node._id }),
    SyllabusNode.countDocuments({ syllabus: syllabus._id, ancestors: node._id }),
    syllabus.ownerType === 'global'
      ? SyllabusNode.countDocuments({ ownerType: 'organization', sourceNodeId: node.nodeId })
      : Promise.resolve(0),
  ]);
  const warnings = [];
  if (descendantCount > 0) {
    warnings.push(
      `This item contains ${descendantCount} nested descendant item${descendantCount === 1 ? '' : 's'} (${childCount} direct child${childCount === 1 ? '' : 'ren'}).`
    );
  }
  if (linkedOrgNodeCount > 0) {
    warnings.push(
      `${linkedOrgNodeCount} organization syllabus node${linkedOrgNodeCount === 1 ? '' : 's'} imported this template item. Deleting it here will NOT remove or overwrite organization copies.`
    );
  }
  const deps = {
    id: node._id.toString(),
    nodeId: node.nodeId,
    title: node.title,
    childCount,
    descendantCount,
    linkedOrgNodeCount,
    hasDependencies: descendantCount > 0 || linkedOrgNodeCount > 0,
    warnings,
  };

  if (deps.descendantCount > 0 && !deleteChildren) {
    throw new ApiError(
      409,
      `"${node.title}" has ${deps.descendantCount} nested item(s). Confirm cascade deletion to remove the branch.`,
      { code: 'HAS_CHILDREN', details: deps }
    );
  }

  const parentId = node.parent;
  const deleteFilter = {
    syllabus: syllabus._id,
    $or: [{ _id: node._id }, { ancestors: node._id }],
  };
  const deletedResult = await SyllabusNode.deleteMany(deleteFilter);

  await normalizeSiblingOrders(syllabus._id, parentId);
  const updatedSyllabus = await markSyllabusModified(syllabus, { bumpVersion: true });
  const treeData = await getTreePayload(updatedSyllabus);

  return {
    deletedCount: deletedResult.deletedCount || 1,
    dependencies: deps,
    syllabusVersion: updatedSyllabus.version,
    isCustomized: Boolean(updatedSyllabus.isCustomized),
    treeData,
  };
}

/**
 * Deep-clones all nodes from a global template syllabus into an independent org copy.
 * Every copied node gets a fresh immutable UUID nodeId + sourceNodeId lineage pointer.
 */
async function cloneSyllabusNodes({ sourceSyllabus, targetSyllabus }) {
  const sourceNodes = await SyllabusNode.find({ syllabus: sourceSyllabus._id })
    .sort({ depth: 1, order: 1, createdAt: 1 })
    .lean();

  if (!sourceNodes.length) return 0;

  const oldIdToNewDocId = new Map();
  const docsToInsert = [];

  for (const src of sourceNodes) {
    const newId = new mongoose.Types.ObjectId();
    oldIdToNewDocId.set(src._id.toString(), newId);
  }

  for (const src of sourceNodes) {
    const mappedParent = src.parent ? oldIdToNewDocId.get(src.parent.toString()) || null : null;
    const mappedAncestors = (src.ancestors || [])
      .map((a) => oldIdToNewDocId.get(a.toString()))
      .filter(Boolean);

    docsToInsert.push({
      _id: oldIdToNewDocId.get(src._id.toString()),
      nodeId: crypto.randomUUID(),
      syllabus: targetSyllabus._id,
      ownerType: targetSyllabus.ownerType,
      organization: targetSyllabus.ownerType === 'organization' ? targetSyllabus.organization : null,
      parent: mappedParent,
      ancestors: mappedAncestors,
      depth: mappedAncestors.length,
      order: src.order || 0,
      title: src.title,
      titleLower: String(src.title || '').trim().toLowerCase(),
      label: src.label || '',
      code: src.code || '',
      description: src.description || '',
      sourceNodeId: src.nodeId, // Preserve immutable reference to global template node
    });
  }

  await SyllabusNode.insertMany(docsToInsert, { ordered: true });
  return docsToInsert.length;
}

module.exports = {
  serializeNode,
  buildNestedTree,
  getTreePayload,
  addNode,
  updateNode,
  moveNode,
  getNodeDependencies,
  deleteNode,
  cloneSyllabusNodes,
  markSyllabusModified,
};
