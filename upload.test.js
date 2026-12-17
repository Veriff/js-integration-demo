const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

// Run the CLI in isolation so each case gets its own exit status and fetch stub.
for (const result of [201, 413, 500, "offline"]) {
  test(`media upload: ${result}`, (t) => {
    const dir = fs.mkdtempSync(path.join(__dirname, "upload-test-"));
    t.after(() => fs.rmSync(dir, { recursive: true }));
    fs.writeFileSync(path.join(dir, "document-front.jpeg"), "document");
    fs.writeFileSync(path.join(dir, "face.jpeg"), "face");

    const stub = `
      global.fetch = async (url, { method, body }) => {
        console.log(method, url);
        if (method === "POST" && url.endsWith("/media") &&
            JSON.parse(body).image.context === "face") {
          if (process.env.RESULT === "offline") throw new Error("offline");
          return new Response(null, { status: Number(process.env.RESULT) });
        }
        return Response.json({ verification: { id: "demo" } }, { status: 201 });
      };
      require("./app.js");
    `;
    const { status, stdout, stderr } = spawnSync(process.execPath, ["-e", stub], {
      cwd: __dirname,
      encoding: "utf8",
      env: {
        API_TOKEN: "test",
        API_SECRET: "test",
        IMAGE_DIR: path.basename(dir),
        RESULT: String(result),
      },
    });

    if (result === 201) {
      assert.equal(status, 0, stderr);
      assert.match(stdout, /Uploaded file face.jpeg/);
      assert.match(stdout, /PATCH .*sessions\/demo/);
    } else {
      assert.equal(status, 1);
      const reason = result === "offline" ? result : `HTTP ${result}`;
      assert.ok(stderr.includes(`Failed to upload face.jpeg: ${reason}`), stderr);
      assert.doesNotMatch(stdout, /Uploaded file face.jpeg|PATCH |GET /);
    }
  });
}
