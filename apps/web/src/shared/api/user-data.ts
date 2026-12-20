import type { User } from "firebase/auth";
import type { Firestore } from "firebase/firestore/lite";
export interface UserTitleState { favorite?: boolean; rating?: number | null; status?: "planned" | "watched" | null; }
async function firestore() { return import("firebase/firestore/lite"); }
export async function saveProfile(db: Firestore, uid: string, data: Record<string, unknown>) {
  const { doc, setDoc, serverTimestamp } = await firestore();
  await setDoc(doc(db, "users", uid), { ...data, updatedAt: serverTimestamp() }, { merge: true });
}
export async function getProfile(db: Firestore, uid: string) {
  const { doc, getDoc } = await firestore(); return (await getDoc(doc(db, "users", uid))).data() ?? {};
}
export async function saveTitleState(db: Firestore, uid: string, titleId: string, state: UserTitleState) {
  const { doc, setDoc, serverTimestamp } = await firestore();
  await setDoc(doc(db, "users", uid, "titleStates", titleId), { ...state, updatedAt: serverTimestamp() }, { merge: true });
}
export async function readTitleStates(db: Firestore, uid: string) {
  const { collection, getDocs } = await firestore(); const snap = await getDocs(collection(db, "users", uid, "titleStates"));
  return Object.fromEntries(snap.docs.map((d) => [d.id, d.data() as UserTitleState]));
}
export async function createList(db: Firestore, uid: string, name: string) {
  const { doc, setDoc, serverTimestamp } = await firestore(); const id = crypto.randomUUID();
  await setDoc(doc(db, "users", uid, "lists", id), { name, createdAt: serverTimestamp() }); return id;
}
export async function addListTitle(db: Firestore, uid: string, listId: string, titleId: string) {
  const { doc, setDoc, serverTimestamp } = await firestore();
  await setDoc(doc(db, "users", uid, "lists", listId, "items", titleId), { titleId, addedAt: serverTimestamp() });
}
export async function readLists(db: Firestore, uid: string) {
  const { collection, getDocs } = await firestore(); const snap = await getDocs(collection(db, "users", uid, "lists"));
  return Promise.all(snap.docs.map(async (d) => {
    const entries = await getDocs(collection(db, "users", uid, "lists", d.id, "items"));
    return { id: d.id, name: String(d.data().name ?? "My list"), titleIds: entries.docs.map((entry) => entry.id) };
  }));
}
export async function deleteAccount(db: Firestore, user: User) {
  const sdk = await firestore();
  for (const group of ["titleStates", "lists"]) {
    const snap = await sdk.getDocs(sdk.collection(db, "users", user.uid, group));
    for (const d of snap.docs) {
      if (group === "lists") {
        const items = await sdk.getDocs(sdk.collection(db, "users", user.uid, "lists", d.id, "items"));
        for (let index = 0; index < items.docs.length; index += 450) {
          const batch = sdk.writeBatch(db); items.docs.slice(index, index + 450).forEach((item) => batch.delete(item.ref)); await batch.commit();
        }
      }
      await sdk.deleteDoc(d.ref);
    }
  }
  await sdk.deleteDoc(sdk.doc(db, "users", user.uid));
  const { deleteUser } = await import("firebase/auth"); await deleteUser(user);
}
