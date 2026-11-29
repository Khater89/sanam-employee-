// النشر على صفحة فيسبوك عن طريق Graph API.
const GRAPH = `https://graph.facebook.com/${process.env.GRAPH_VERSION || "v23.0"}`;

async function graph(path, { method = "GET", token, body } = {}) {
  const url = new URL(`${GRAPH}/${path}`);
  const init = { method, headers: {} };
  if (method === "GET") {
    url.searchParams.set("access_token", token);
  } else {
    init.headers["Content-Type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams({ ...body, access_token: token });
  }
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data.error?.message || `HTTP ${res.status}`;
    throw new Error(`Facebook API: ${msg}`);
  }
  return data;
}

// آخر بوستات الصفحة، عشان سما ما تكرر حالها
export async function getRecentPosts(pageId, token, limit = 8) {
  const data = await graph(`${pageId}/posts?fields=message,created_time&limit=${limit}`, { token });
  return (data.data || []).map((p) => p.message).filter(Boolean);
}

export async function publishPost(pageId, token, message) {
  const data = await graph(`${pageId}/feed`, { method: "POST", token, body: { message } });
  return data.id;
}
