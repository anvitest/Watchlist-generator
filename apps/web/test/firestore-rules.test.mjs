import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { assertFails, assertSucceeds, initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteDoc, doc, getDoc, setDoc } from "firebase/firestore";

const projectId = "watchlist-rules-test";
let environment;
before(async () => {
  const rules = await readFile(new URL("../../../firestore.rules", import.meta.url), "utf8");
  environment = await initializeTestEnvironment({ projectId, firestore: { rules } });
});
after(async () => { await environment?.cleanup(); });

test("a user can write their own profile, title state, and list entries", async () => {
  const db = environment.authenticatedContext("user-a").firestore();
  await assertSucceeds(setDoc(doc(db, "users/user-a"), { displayName: "A" }));
  await assertSucceeds(setDoc(doc(db, "users/user-a/titleStates/title-1"), { favorite: true, rating: 5, status: "planned" }));
  await assertSucceeds(setDoc(doc(db, "users/user-a/lists/list-1"), { name: "Weekend" }));
  await assertSucceeds(setDoc(doc(db, "users/user-a/lists/list-1/items/title-1"), { titleId: "title-1" }));
  assert.equal((await getDoc(doc(db, "users/user-a/titleStates/title-1"))).data().rating, 5);
});

test("a user cannot access another user's data or public catalogue documents", async () => {
  const owner = environment.authenticatedContext("owner").firestore();
  const other = environment.authenticatedContext("other").firestore();
  await assertSucceeds(setDoc(doc(owner, "users/owner"), { displayName: "Owner" }));
  await assertFails(getDoc(doc(other, "users/owner")));
  await assertFails(setDoc(doc(other, "users/owner/titleStates/title-1"), { favorite: true }));
  await assertFails(deleteDoc(doc(other, "users/owner")));
  await assertFails(getDoc(doc(other, "titles/title-1")));
});

test("ratings outside 1 through 5 and unauthenticated reads are rejected", async () => {
  const signedIn = environment.authenticatedContext("user-b").firestore();
  const anonymous = environment.unauthenticatedContext().firestore();
  await assertFails(setDoc(doc(signedIn, "users/user-b/titleStates/title-1"), { rating: 6 }));
  await assertFails(setDoc(doc(signedIn, "users/user-b/titleStates/title-2"), { status: "streaming" }));
  await assertFails(getDoc(doc(anonymous, "users/user-b")));
  await assertFails(getDoc(doc(anonymous, "users/user-b/titleStates/title-1")));
});
