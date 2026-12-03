async function readChatStream(response, onDelta) {
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("The response stream ended before completion.");
      buffer += value;
      let split;
      while ((split = buffer.indexOf("\n")) >= 0) {
        const frame = JSON.parse(buffer.slice(0, split));
        buffer = buffer.slice(split + 1);
        if (frame.error)
          throw Object.assign(new Error(frame.error.message), {
            status: frame.status,
            code: frame.error.code,
          });
        if (frame.run) return frame.run;
        if ("delta" in frame) onDelta(frame.delta);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
export function createApi(getToken, lock) {
  return async function api(path, options = {}) {
    const { onDelta, ...fetchOptions } = options;
    const response = await fetch(path, {
      ...fetchOptions,
      headers: {
        ...options.headers,
        ...window.InspectorOperatorSession.headers(getToken()),
      },
      signal: AbortSignal.timeout(path.endsWith("/messages") ? 150000 : 60000),
    });
    if (
      response.ok &&
      onDelta &&
      response.headers.get("content-type")?.includes("application/x-ndjson")
    )
      return readChatStream(response, onDelta);
    if (response.ok && options.blob) return response.blob();
    let body;
    try {
      body = await response.json();
    } catch {
      body = {};
    }
    if (!response.ok) {
      if (response.status === 401) lock();
      const error = new Error(
        body.message || `Request failed (${response.status})`,
      );
      error.status = response.status;
      error.code = body.code;
      throw error;
    }
    return body;
  };
}
