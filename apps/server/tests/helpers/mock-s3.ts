/**
 * 内存版 S3 兼容服务：路径风格 `/<bucket>/<key>`，自定义下载域 `/cdn/<key>`。
 * 支持 PUT / HEAD / GET（含单段 Range）/ DELETE，要求 SigV4 头或预签名查询参数。
 */
export interface MockS3Object {
	data: Uint8Array;
	contentType: string;
	cacheControl: string | null;
}

export interface MockS3Request {
	method: string;
	key: string;
	range: string | null;
}

export function startMockS3Server() {
	const store = new Map<string, MockS3Object>();
	const requests: MockS3Request[] = [];

	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(request) {
			const url = new URL(request.url);
			const pathname = decodeURIComponent(url.pathname);
			const isCdn = pathname.startsWith("/cdn/");
			let key = "";
			if (isCdn) {
				key = pathname.slice("/cdn/".length);
			} else {
				const parts = pathname.replace(/^\/+/, "").split("/");
				if (parts.length < 2) {
					return new Response("Bad Request", { status: 400 });
				}
				key = parts.slice(1).join("/");
			}
			requests.push({
				method: request.method,
				key,
				range: request.headers.get("range"),
			});

			if (!isCdn) {
				const hasAuth =
					Boolean(request.headers.get("authorization")) ||
					Boolean(url.searchParams.get("X-Amz-Signature"));
				if (!hasAuth) {
					return new Response("<Error><Code>AccessDenied</Code></Error>", {
						status: 403,
					});
				}
			}

			if (request.method === "PUT") {
				const bytes = new Uint8Array(await request.arrayBuffer());
				store.set(key, {
					data: bytes,
					contentType:
						request.headers.get("content-type") ?? "application/octet-stream",
					cacheControl: request.headers.get("cache-control"),
				});
				return new Response(null, {
					status: 200,
					headers: { ETag: `"mock-etag-${bytes.byteLength}"` },
				});
			}

			if (request.method === "HEAD") {
				const object = store.get(key);
				if (!object) {
					return new Response(null, { status: 404 });
				}
				return new Response(null, {
					status: 200,
					headers: {
						"Content-Length": String(object.data.byteLength),
						"Content-Type": object.contentType,
						ETag: `"mock-etag-${object.data.byteLength}"`,
					},
				});
			}

			if (request.method === "GET") {
				const object = store.get(key);
				if (!object) {
					return new Response("<Error><Code>NoSuchKey</Code></Error>", {
						status: 404,
					});
				}
				const range = request.headers.get("range");
				const match = range?.match(/^bytes=(\d+)-(\d+)$/);
				if (match) {
					const start = Number(match[1]);
					const end = Math.min(Number(match[2]), object.data.byteLength - 1);
					const chunk = object.data.subarray(start, end + 1);
					return new Response(chunk, {
						status: 206,
						headers: {
							"Content-Type": object.contentType,
							"Content-Length": String(chunk.byteLength),
							"Content-Range": `bytes ${start}-${end}/${object.data.byteLength}`,
						},
					});
				}
				return new Response(object.data, {
					status: 200,
					headers: {
						"Content-Type": object.contentType,
						"Content-Length": String(object.data.byteLength),
					},
				});
			}

			if (request.method === "DELETE") {
				store.delete(key);
				return new Response(null, { status: 204 });
			}

			return new Response("Method Not Allowed", { status: 405 });
		},
	});

	return {
		server,
		store,
		requests,
		endpoint: `http://127.0.0.1:${server.port}`,
		downloadBaseUrl: `http://127.0.0.1:${server.port}/cdn`,
	};
}
