/* [patch1 v4.1.0] Reads the two bundled DE442S kernel parts off the main thread: fetches them (same origin only, the URLs
   come from moon-engine.js), checks each part's length, joins them and computes the SHA-256 of the joined file, then hands
   the joined bytes back (transferred, not copied). moon-engine.js compares the hash with KERNEL_SHA256 before the kernel is
   parsed, exactly as on the main thread; if anything here fails, the main-thread path runs instead. No network beyond
   the app's own files, no imports. */
self.onmessage = async event => {
  const { urls, sizes, total } = event.data || {};
  try {
    const out = new Uint8Array(total);
    let at = 0;
    for (let i = 0; i < urls.length; i++) {
      const response = await fetch(urls[i]);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      if (buffer.byteLength !== sizes[i]) throw new Error('part length');
      out.set(new Uint8Array(buffer), at);
      at += buffer.byteLength;
    }
    if (at !== total) throw new Error('joined length');
    const digest = await self.crypto.subtle.digest('SHA-256', out.buffer);
    const sha = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
    self.postMessage({ ok: true, sha, buffer: out.buffer }, [out.buffer]);
  } catch (error) {
    self.postMessage({ ok: false, error: String(error && error.message || error) });
  }
};
