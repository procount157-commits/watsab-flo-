//   npx tsx src/lib/__tests__/wa-version-pick.test.ts
import assert from "node:assert/strict";
import { pickVersion, rejectVersion, acceptVersion, isRejectedVersion, REJECTED_FOR_MS, type WaVersion } from "../wa-version-pick";

const old: WaVersion = [2, 3000, 1043857760], live: WaVersion = [2, 3000, 1056658690];
assert.deepEqual(pickVersion([old, live]), old);              // nothing refused: the first
rejectVersion(old, 1000);
assert.deepEqual(pickVersion([old, live], 2000), live);       // refused: passed over
rejectVersion(live, 1000);
assert.deepEqual(pickVersion([old, live], 2000), live);       // all refused: the newest
assert.equal(isRejectedVersion(old, 1001 + REJECTED_FOR_MS), false); // not for ever
acceptVersion(live);
assert.equal(isRejectedVersion(live, 2000), false);           // it connected: good again
assert.equal(pickVersion([]), null);
console.log("wa-version-pick: 6/6 ✅");
