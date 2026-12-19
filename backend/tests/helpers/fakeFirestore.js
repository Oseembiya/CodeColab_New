// An in-memory stand-in for the parts of the Firestore Admin API that the
// backend uses. Tests run against it instead of a real database, so they are
// fast, need no credentials and never touch real data.
//
// Supported:
//   db.collection(name).doc(id?)            auto ids when id is omitted
//   ref.get() / set(data, {merge}) / update(data) / delete()
//   ref.collection(name)                    subcollections
//   collection.where(field, "==" | "array-contains", value).orderBy().limit().get()
//   db.batch(), db.runTransaction(fn)
//   FieldValue.increment(n), FieldValue.arrayUnion(...values), FieldValue.delete()
//
// Test helpers:
//   db.reset(seed)       replace all data, e.g. reset({ sessions: { s1: {...} } })
//   db.read(path, id)    the stored object (or undefined), e.g. read("sessions", "s1")
//                        subcollection paths look like "sessions/s1/content"
//   db.dump()            every non-empty collection as a plain object
const SENTINEL = Symbol("FieldValue");

// Copies data the way Firestore does (you never share objects with the
// database). Not structuredClone: under Jest that creates Dates from another
// JavaScript realm, so `toBeInstanceOf(Date)` would fail.
const clone = (value) => {
  if (value instanceof Date) return new Date(value.getTime());
  if (Array.isArray(value)) return value.map(clone);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, clone(v)]),
    );
  }
  return value;
};

const FieldValue = {
  increment: (n) => ({ [SENTINEL]: "increment", n }),
  arrayUnion: (...values) => ({ [SENTINEL]: "arrayUnion", values }),
  delete: () => ({ [SENTINEL]: "delete" }),
};

// Apply `fields` on top of `base`, resolving FieldValue sentinels.
const applyFields = (base, fields) => {
  const out = { ...base };
  for (const [key, value] of Object.entries(fields)) {
    const kind = value && value[SENTINEL];
    if (kind === "increment") {
      out[key] = (typeof out[key] === "number" ? out[key] : 0) + value.n;
    } else if (kind === "arrayUnion") {
      const array = Array.isArray(out[key]) ? [...out[key]] : [];
      for (const item of value.values)
        if (!array.includes(item)) array.push(item);
      out[key] = array;
    } else if (kind === "delete") {
      delete out[key];
    } else {
      out[key] = clone(value);
    }
  }
  return out;
};

function createFakeFirestore(seed = {}) {
  let collections = new Map(); // collection path -> Map(id -> data)
  let autoId = 0;

  const collectionData = (path) => {
    if (!collections.has(path)) collections.set(path, new Map());
    return collections.get(path);
  };

  const reset = (newSeed = {}) => {
    collections = new Map();
    for (const [path, docs] of Object.entries(newSeed)) {
      for (const [id, data] of Object.entries(docs)) {
        collectionData(path).set(id, clone(data));
      }
    }
  };

  const snapshot = (path, id) => {
    const data = collectionData(path).get(id);
    return {
      id,
      ref: docRef(path, id),
      exists: data !== undefined,
      data: () => (data === undefined ? undefined : clone(data)),
    };
  };

  const docRef = (path, id) => ({
    id,
    path: `${path}/${id}`,
    get: async () => snapshot(path, id),
    set: async (data, { merge = false } = {}) => {
      const base = merge ? collectionData(path).get(id) || {} : {};
      collectionData(path).set(id, applyFields(base, data));
    },
    update: async (data) => {
      if (!collectionData(path).has(id)) {
        throw new Error(`5 NOT_FOUND: No document to update: ${path}/${id}`);
      }
      collectionData(path).set(
        id,
        applyFields(collectionData(path).get(id), data),
      );
    },
    delete: async () => {
      collectionData(path).delete(id);
    },
    collection: (name) => collectionRef(`${path}/${id}/${name}`),
  });

  const matches = (data, [field, op, value]) => {
    if (op === "==") return data[field] === value;
    if (op === "array-contains")
      return Array.isArray(data[field]) && data[field].includes(value);
    throw new Error(`fakeFirestore: unsupported operator ${op}`);
  };

  const query = (path, filters = [], order = null, max = Infinity) => ({
    where: (field, op, value) =>
      query(path, [...filters, [field, op, value]], order, max),
    orderBy: (field, direction = "asc") =>
      query(path, filters, [field, direction], max),
    limit: (n) => query(path, filters, order, n),
    get: async () => {
      let docs = [...collectionData(path).keys()]
        .map((id) => snapshot(path, id))
        .filter((doc) =>
          filters.every((filter) => matches(doc.data(), filter)),
        );
      if (order) {
        const [field, direction] = order;
        const sign = direction === "desc" ? -1 : 1;
        docs.sort((a, b) => (a.data()[field] > b.data()[field] ? sign : -sign));
      }
      docs = docs.slice(0, max);
      return {
        docs,
        empty: docs.length === 0,
        size: docs.length,
        forEach: (fn) => docs.forEach(fn),
      };
    },
  });

  const collectionRef = (path) => ({
    ...query(path),
    doc: (id) => docRef(path, id ?? `auto${++autoId}`),
    add: async (data) => {
      const ref = docRef(path, `auto${++autoId}`);
      await ref.set(data);
      return ref;
    },
  });

  reset(seed);

  return {
    collection: (name) => collectionRef(name),
    batch: () => {
      const operations = [];
      return {
        set: (ref, data, options) =>
          operations.push(() => ref.set(data, options)),
        update: (ref, data) => operations.push(() => ref.update(data)),
        delete: (ref) => operations.push(() => ref.delete()),
        commit: async () => {
          for (const operation of operations) await operation();
        },
      };
    },
    // Runs fn once; good enough for single-process tests.
    runTransaction: async (fn) =>
      fn({
        get: (ref) => ref.get(),
        set: (ref, data, options) => ref.set(data, options),
        update: (ref, data) => ref.update(data),
      }),
    reset,
    read: (path, id) => {
      const data = collectionData(path).get(id);
      return data === undefined ? undefined : clone(data);
    },
    dump: () => {
      const out = {};
      for (const [path, docs] of collections) {
        if (docs.size > 0) out[path] = clone(Object.fromEntries(docs));
      }
      return out;
    },
  };
}

// Tokens look like "token-<uid>"; anything else is rejected, like an invalid
// or expired Firebase ID token would be.
const fakeAuth = {
  verifyIdToken: async (token) => {
    const match = /^token-(\w+)$/.exec(token || "");
    if (!match) throw new Error("Invalid token");
    const uid = match[1];
    return { uid, name: `User ${uid}`, email: `${uid}@example.test` };
  },
};

module.exports = { createFakeFirestore, fakeAuth, FieldValue };
