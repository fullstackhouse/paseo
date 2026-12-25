// FSH fork: hand a freshly uploaded iOS build to the TestFlight public-link group
// (fsh-ios.yml, job `public-testflight`).
//
// Apple adds new builds to internal groups by itself, never to external ones, so without this
// the public link would serve the first approved build forever. Steps: wait until App Store
// Connect has processed the build, add it to the group, submit it for beta review. The first
// build of each app version waits for Apple's review; later builds of an approved version are
// approved automatically.
//
// Env: ASC_API_KEY_P8, ASC_API_KEY_ID, ASC_API_ISSUER_ID, ASC_APP_ID, TESTFLIGHT_PUBLIC_GROUP_ID,
// FSH_IOS_BUILD_NUMBER.
import crypto from "node:crypto";

const env = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const key = env("ASC_API_KEY_P8");
const keyId = env("ASC_API_KEY_ID");
const issuerId = env("ASC_API_ISSUER_ID");
const appId = env("ASC_APP_ID");
const groupId = env("TESTFLIGHT_PUBLIC_GROUP_ID");
const buildNumber = env("FSH_IOS_BUILD_NUMBER");

const PROCESSING_TIMEOUT_MS = 60 * 60 * 1000;
const POLL_MS = 60 * 1000;

function token() {
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: "ES256", kid: keyId, typ: "JWT" })}.${b64({
    iss: issuerId,
    iat: now,
    exp: now + 600,
    aud: "appstoreconnect-v1",
  })}`;
  const signature = crypto
    .sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" })
    .toString("base64url");
  return `${unsigned}.${signature}`;
}

async function asc(method, path, body) {
  const init = {
    method,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
  };
  if (body) init.body = JSON.stringify(body);
  const response = await fetch(`https://api.appstoreconnect.apple.com${path}`, init);
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

async function waitForProcessedBuild() {
  const deadline = Date.now() + PROCESSING_TIMEOUT_MS;
  const query = `filter[app]=${appId}&filter[version]=${buildNumber}&fields[builds]=version,processingState&limit=1`;
  while (Date.now() < deadline) {
    const { status, json } = await asc("GET", `/v1/builds?${query}`);
    if (status !== 200) throw new Error(`Listing builds failed: ${status} ${JSON.stringify(json)}`);
    const build = json.data[0];
    const state = build?.attributes.processingState ?? "NOT_LISTED_YET";
    console.log(`Build ${buildNumber}: ${state}`);
    if (state === "VALID") return build.id;
    if (state === "FAILED" || state === "INVALID") {
      throw new Error(`App Store Connect could not process build ${buildNumber}: ${state}`);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`Build ${buildNumber} was not processed within an hour`);
}

const buildId = await waitForProcessedBuild();

const added = await asc("POST", `/v1/betaGroups/${groupId}/relationships/builds`, {
  data: [{ type: "builds", id: buildId }],
});
if (added.status !== 204) {
  throw new Error(
    `Adding the build to the public group failed: ${added.status} ${JSON.stringify(added.json)}`,
  );
}
console.log("Added to the public-link group");

const existing = await asc("GET", `/v1/builds/${buildId}/betaAppReviewSubmission`);
if (existing.status === 200 && existing.json.data) {
  console.log(`Beta review already submitted: ${existing.json.data.attributes.betaReviewState}`);
} else {
  const submitted = await asc("POST", "/v1/betaAppReviewSubmissions", {
    data: {
      type: "betaAppReviewSubmissions",
      relationships: { build: { data: { type: "builds", id: buildId } } },
    },
  });
  const busy = submitted.json?.errors?.some(
    (error) => error.code === "ENTITY_UNPROCESSABLE.ANOTHER_BUILD_IN_REVIEW",
  );
  if (busy) {
    // Apple reviews one build per version at a time. This build stays in the group unreviewed;
    // the first push after that review ends submits its own, newer build.
    console.log(
      "::notice::Another build of this version is in beta review; this one was not submitted",
    );
  } else if (submitted.status !== 201) {
    throw new Error(
      `Beta review submission failed: ${submitted.status} ${JSON.stringify(submitted.json)}`,
    );
  } else {
    console.log(`Beta review: ${submitted.json.data.attributes.betaReviewState}`);
  }
}
