const http = require("node:http"),
  crypto = require("node:crypto");
exports.createServer = () => {
  const resources = new Map();
  return http.createServer(async (req, res) => {
    const u = new URL(req.url, "http://local");
    let raw = "";
    for await (const c of req) raw += c;
    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw;
    }
    res.setHeader("content-type", "application/json");
    res.setHeader("set-cookie", "session=SYNTHETIC_COOKIE_SECRET");
    const json = (status, body) => {
      res.statusCode = status;
      res.end(JSON.stringify(body));
    };
    if (u.pathname === "/slow")
      await new Promise((r) =>
        setTimeout(r, Number(u.searchParams.get("delay") ?? 120)),
      );
    if (u.pathname === "/reset") {
      req.socket.destroy();
      return;
    }
    if (u.pathname === "/diagnostic-xml") {
      res.setHeader("content-type", "application/xml");
      res.end("<customer><name>John</name></customer>");
      return;
    }
    if (u.pathname === "/auth") {
      json(200, { token: "SYNTHETIC_TOKEN_SECRET", status: "ready" });
      return;
    }
    if (u.pathname === "/resources" && req.method === "POST") {
      if (!req.headers.authorization) {
        json(401, { error: "unauthorized" });
        return;
      }
      const id = crypto.randomUUID();
      resources.set(id, { ...data, id });
      json(201, resources.get(id));
      return;
    }
    if (u.pathname.startsWith("/resources/")) {
      const id = u.pathname.split("/")[2];
      if (!resources.has(id)) {
        json(404, { error: "missing" });
        return;
      }
      if (["PUT", "PATCH"].includes(req.method))
        resources.set(id, { ...resources.get(id), ...data });
      if (req.method === "DELETE") {
        resources.delete(id);
        res.statusCode = 204;
        res.end();
        return;
      }
      json(200, resources.get(id));
      return;
    }
    if (u.pathname.startsWith("/status/")) {
      json(Number(u.pathname.split("/")[2]), {
        status: "ready",
        value: 7,
        password: "SYNTHETIC_BODY_SECRET",
      });
      return;
    }
    if (u.pathname === "/redirect") {
      res.writeHead(302, { location: "/value" });
      res.end();
      return;
    }
    if (u.pathname === "/empty") {
      res.statusCode = 204;
      res.end();
      return;
    }
    if (u.pathname === "/large") {
      json(200, { value: "X".repeat(40000) });
      return;
    }
    if (u.pathname === "/malformed") {
      res.end("{broken SYNTHETIC_TEXT_SECRET");
      return;
    }
    if (u.pathname === "/binary") {
      res.setHeader("content-type", "application/octet-stream");
      res.end(Buffer.from([0, 255, 4, 6]));
      return;
    }
    if (["/text", "/xml", "/html"].includes(u.pathname)) {
      res.setHeader(
        "content-type",
        u.pathname === "/xml"
          ? "application/xml"
          : u.pathname === "/html"
            ? "text/html"
            : "text/plain",
      );
      res.end("<script>globalThis.PWNED=true</script> SYNTHETIC_TEXT_SECRET");
      return;
    }
    json(200, {
      method: req.method,
      status: "ready",
      value: 7,
      password: "SYNTHETIC_BODY_SECRET",
      note: "</script><script>globalThis.PWNED=true</script>",
      payload: data,
      query: [...u.searchParams],
    });
  });
};
