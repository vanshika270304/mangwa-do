// Small private JSON files on Vercel Blob. ETags stop two requests from overwriting each other.
import { BlobPreconditionFailedError, get, put } from '@vercel/blob';

// Files over about 1 KB come back compressed, with a weak tag (W/"..."). Saving needs the plain one.
export const strong = (etag) => etag.replace(/^W\//, '');

export async function read(path) {
  const r = await get(path, { access: 'private', useCache: false });
  if (!r?.stream) return { data: null, etag: null };
  return { data: await new Response(r.stream).json(), etag: strong(r.blob.etag) };
}

// Reads, changes and saves. `change` may run again if someone else saved first.
export async function update(path, change, io = { read, put }) {
  for (let i = 0; i < 6; i++) {
    const { data, etag } = await io.read(path);
    const next = change(data);
    if (!next) return data;
    try {
      await io.put(path, JSON.stringify(next), {
        access: 'private', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60,
        ...(etag ? { ifMatch: etag, allowOverwrite: true } : { allowOverwrite: false }),
      });
      return next;
    } catch (e) {
      const clash = e instanceof BlobPreconditionFailedError || (!etag && /already exists/i.test(e.message));
      if (!clash) throw e;
      await new Promise((done) => setTimeout(done, 60 + Math.random() * 150));
    }
  }
  throw new Error('Busy. Please try again.');
}
