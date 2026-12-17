// Dependencies
const fs = require("fs");
const crypto = require("crypto");

// Globals
const API_TOKEN = process.env.API_TOKEN;
const API_SECRET = process.env.API_SECRET;
const API_URL = process.env.API_URL || "https://api.veriff.me/v1";
const WEBHOOK_PORT = process.env.WEBHOOK_PORT;
const IMAGE_DIR = process.env.IMAGE_DIR || "documents";

if (!API_TOKEN) throw "API_TOKEN environment variable is required";
if (!API_SECRET) throw "API_SECRET environment variable is required";

let webhookServer;

// Initialize
(async () => {
  try {
    const files = fs
      .readdirSync("./" + IMAGE_DIR)
      .filter((file) => file.match(/.*\.(jpg|jpeg|png)/gi));
    const session = await start();
    const verificationId = session.verification.id;
    console.log("Started verification with an id of", verificationId);

    const uploads = files.map(async (file) => {
      await upload(verificationId, file);
      console.log("Uploaded file", file);
    });

    await Promise.all(uploads);
    await end(verificationId);
    console.log("Ended verification");

    console.log("Getting media for the verification session");
    const media = await getMedia(verificationId);
    console.log(JSON.stringify(media, null, 4));
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
    webhookServer?.close();
  }
})();

async function start() {
  try {
    const payload = {
      verification: {
        person: {
          firstName: "Nican Onio",
          lastName: "Xander [EXAMPLE]",
          idNumber: "001-1505561-1",
        },
        document: {
          number: "VL0199336",
          type: "PASSPORT",
          country: "DO",
        },
        lang: "en",
        features: ["selfid"],
        timestamp: timestamp(),
      },
    };

    const headers = {
      "x-auth-client": API_TOKEN,
      "x-hmac-signature": generateSignature(payload, API_SECRET),
      "content-type": "application/json",
    };

    const options = {
      method: "POST",
      headers: headers,
      body: JSON.stringify(payload),
    };
    const response = await fetch(API_URL + "/sessions", options);
    return await response.json();
  } catch (err) {
    console.log("verify method error", err);
  }
}

async function upload(verificationId, file) {
  try {
    const payload = {
      image: {
        context: file.split(".")[0],
        content: readImage(IMAGE_DIR + "/" + file),
        timestamp: timestamp(),
      },
    };

    const headers = {
      "x-auth-client": API_TOKEN,
      "x-hmac-signature": generateSignature(payload, API_SECRET),
      "content-type": "application/json",
    };

    const options = {
      method: "POST",
      headers: headers,
      body: JSON.stringify(payload),
    };
    const response = await fetch(
      API_URL + "/sessions/" + verificationId + "/media",
      options
    );
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch (err) {
    throw new Error(`Failed to upload ${file}: ${err.message}`, { cause: err });
  }
}

async function getMedia(verificationId) {
  try {
    const headers = {
      "x-auth-client": API_TOKEN,
      "x-hmac-signature": generateSignature(verificationId, API_SECRET),
    };

    const options = { method: "GET", headers: headers };
    const response = await fetch(
      API_URL + "/sessions/" + verificationId + "/media",
      options
    );
    return await response.json();
  } catch (err) {
    console.log("getMedia method error", err);
  }
}

async function end(verificationId) {
  try {
    const payload = {
      verification: {
        frontState: "done",
        status: "submitted",
        timestamp: timestamp(),
      },
    };

    const headers = {
      "x-auth-client": API_TOKEN,
      "x-hmac-signature": generateSignature(payload, API_SECRET),
      "content-type": "application/json",
    };

    const options = {
      method: "PATCH",
      headers: headers,
      body: JSON.stringify(payload),
    };
    const response = await fetch(
      API_URL + "/sessions/" + verificationId,
      options
    );
    return await response.json();
  } catch (err) {
    console.log("done method error", err);
  }
}

function timestamp() {
  return new Date().toISOString();
}

function readImage(file) {
  const bitmap = fs.readFileSync(file);
  return Buffer.from(bitmap).toString("base64");
}

function generateSignature(payload, secret) {
  if (payload.constructor === Object) {
    payload = JSON.stringify(payload);
  }

  if (payload.constructor !== Buffer) {
    payload = Buffer.from(payload, "utf8");
  }

  const signature = crypto.createHmac("sha256", secret);
  signature.update(payload);
  return signature.digest("hex");
}

function isSignatureValid(data) {
  const { signature, secret } = data;
  let { payload } = data;

  if (data.payload.constructor === Object) {
    payload = JSON.stringify(data.payload);
  }
  if (payload.constructor !== Buffer) {
    payload = Buffer.from(payload, "utf8");
  }
  const hash = crypto.createHmac("sha256", secret);
  hash.update(payload);
  const digest = hash.digest("hex");
  return digest === signature.toLowerCase();
}

// Receive a web hook locally
if (WEBHOOK_PORT) {
  const express = require("express");
  const app = express();
  app.use(express.json());

  app.post("/verification/", (req, res) => {
    const signature = req.get("x-hmac-signature");
    const secret = API_SECRET;
    const payload = req.body;

    console.log("Received a webhook");
    // Express 5 leaves req.body undefined when the JSON parser didn't run
    if (!payload || !signature) {
      console.log("Rejected webhook: missing JSON body or signature header");
      res.status(400).json({ status: "error" });
      return;
    }
    console.log(
      "Validated signature:",
      isSignatureValid({ signature, secret, payload })
    );
    console.log("Payload", JSON.stringify(payload, null, 4));
    res.json({ status: "success" });
    process.exit();
  });

  // Express 5 passes listen errors (e.g. EADDRINUSE) to the callback
  webhookServer = app.listen(WEBHOOK_PORT, (error) => {
    if (error) {
      throw error;
    }
    console.log("Listening for webhooks on port", WEBHOOK_PORT);
  });
}
