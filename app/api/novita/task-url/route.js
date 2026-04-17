const NOVITA_BASE = "https://api.novita.ai";

function imagesFromTaskResult(taskData) {
  if (!taskData || typeof taskData !== "object") return [];
  const root = Array.isArray(taskData.images) ? taskData.images : [];
  if (root.length) return root;
  const legacy = Array.isArray(taskData.imgs) ? taskData.imgs : [];
  if (legacy.length) return legacy;
  return Array.isArray(taskData.task?.images) ? taskData.task.images : [];
}

export async function GET(request) {
  const apiKey = process.env.NOVITA_API_KEY?.trim();
  if (!apiKey) {
    return Response.json({ code: "MISSING_API_KEY", error: "NOVITA_API_KEY is not set on the server" }, { status: 500 });
  }

  const { searchParams } = new URL(request.url);
  const taskId = searchParams.get("task_id")?.trim();
  if (!taskId) {
    return Response.json({ code: "MISSING_TASK_ID", error: "task_id is required" }, { status: 400 });
  }

  try {
    const res = await fetch(
      `${NOVITA_BASE}/v3/async/task-result?task_id=${encodeURIComponent(taskId)}`,
      { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } },
    );
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      return Response.json({ code: "BAD_NOVITA_JSON", error: "invalid json from Novita" }, { status: 502 });
    }
    if (!res.ok) {
      return Response.json({
        code: "NOVITA_TASK_RESULT_FAILED",
        error: data?.message || data?.error || `HTTP ${res.status}`,
        details: data,
      }, { status: res.status >= 400 && res.status < 500 ? res.status : 502 });
    }

    const status = data?.task?.status || null;
    const images = imagesFromTaskResult(data);
    const first = images[0] || null;
    const url = first?.image_url || null;
    return Response.json({
      ok: Boolean(url),
      task_id: taskId,
      status,
      url,
      image_type: first?.image_type ?? null,
    });
  } catch (e) {
    return Response.json(
      { code: "NOVITA_TASK_RESULT_ERROR", error: String(e?.message || e) },
      { status: 502 },
    );
  }
}
