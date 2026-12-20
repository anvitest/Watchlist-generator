import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { User } from "firebase/auth";
import { getAuthClient, getFirestoreClient, reauthenticateGoogle, signInWithGoogle, signOutUser } from "./shared/config/firebase";
import { firebaseConfigured } from "./shared/config/env";
import { addListTitle, createList, deleteAccount, getProfile, readLists, readTitleStates, saveProfile, saveTitleState, type UserTitleState } from "./shared/api/user-data";
import { getCatalogue, type Title } from "./shared/api/catalogue";
import { ImageLoader } from "./components/ImageLoader";
import { Button } from "@watchlist/ui";
import "@watchlist/ui/styles.css";
import "./App.css";

type List = { id: string; name: string; titleIds: string[] };
function providerSearchUrl(provider: string, title: string) {
  const query = encodeURIComponent(title);
  if (provider.toLowerCase() === "netflix") return `https://www.netflix.com/search?q=${query}`;
  if (provider.toLowerCase() === "prime video") return `https://www.primevideo.com/search?phrase=${query}`;
  return `https://www.google.com/search?q=${encodeURIComponent(`${title} watch on ${provider}`)}`;
}
function AdminPortal() {
  const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false); const [items, setItems] = useState<Title[]>([]);
  async function refresh() { const response = await fetch("/api/admin/titles"); if (response.ok) { const data = await response.json() as { items: Title[] }; setItems(data.items); } }
  useEffect(() => {
    let active = true;
    fetch("/api/admin/titles").then(async (response) => response.ok ? response.json() as Promise<{ items: Title[] }> : { items: [] }).then((data) => { if (active) setItems(data.items); });
    return () => { active = false; };
  }, []);
  async function replaceImage(item: Title, image: File) {
    const form = new FormData(); form.set("title", item.title); form.set("year", String(item.year)); form.set("kind", item.kind); form.set("overview", item.overview); form.set("services", item.services.join(", ")); form.set("image", image);
    const response = await fetch(`/api/admin/titles/${item.id}`, { method: "PUT", body: form });
    if (response.ok) { const data = await response.json() as { item: Title }; setItems((old) => old.map((current) => current.id === item.id ? data.item : current)); setMessage("Poster replaced."); }
    else { const data = await response.json() as { error?: string }; setMessage(data.error ?? "Poster replacement failed."); }
  }
  async function removeTitle(item: Title) { if (!confirm(`Delete ${item.title} and its image?`)) return; const response = await fetch(`/api/admin/titles/${item.id}`, { method: "DELETE" }); if (response.ok) { setItems((old) => old.filter((x) => x.id !== item.id)); setMessage("Title deleted."); } else setMessage("Delete failed."); }
  async function editTitle(item: Title) {
    const title = prompt("Title name", item.title); if (title === null) return;
    const yearText = prompt("Release year", String(item.year)); if (yearText === null) return;
    const overview = prompt("Short description", item.overview); if (overview === null) return;
    const services = prompt("Streaming services, comma separated", item.services.join(", ")); if (services === null) return;
    const response = await fetch(`/api/admin/titles/${item.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, year: Number(yearText), kind: item.kind, overview, services: services.split(",").map((x) => x.trim()).filter(Boolean) }) });
    if (response.ok) { await refresh(); setMessage("Title updated."); } else { const data = await response.json() as { error?: string }; setMessage(data.error ?? "Update failed."); }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMessage(""); const form = e.currentTarget;
    try { const response = await fetch("/api/admin/titles", { method: "POST", body: new FormData(form) }); const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Upload failed"); form.reset(); setMessage("Title published."); await refresh();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Upload failed"); } finally { setBusy(false); }
  }
  return <main className="admin-shell"><a href="/" className="brand">◉ watchlist</a><p className="eyebrow">CATALOGUE STUDIO</p><h1>Publish a title</h1><p className="muted">This page and its API require Cloudflare Access. Images are checked and published to R2.</p>
    <form className="admin-form" onSubmit={submit}><label>Title<input name="title" required maxLength={120} /></label><div className="form-row"><label>Year<input name="year" type="number" min="1888" max="2200" required /></label><label>Type<select name="kind"><option>Movie</option><option>Series</option></select></label></div><label>Overview<textarea name="overview" rows={4} maxLength={2000} /></label><label>Available on (comma separated)<input name="services" placeholder="Netflix, Prime Video" /></label><label>Poster image<input name="image" type="file" accept="image/jpeg,image/png,image/webp" required /></label><button disabled={busy}>{busy ? "Publishing…" : "Publish title"}</button></form>{message && <p role="status" className="notice">{message}</p>}<section className="admin-library"><h2>Published titles <span>{items.length}</span></h2>{items.length === 0 ? <p className="muted">No titles published yet.</p> : items.map((item) => <article className="admin-row" key={item.id}><ImageLoader src={item.imageUrl} alt="" className="admin-thumb"/><div><strong>{item.title}</strong><small>{item.year} · {item.kind} · {item.services.join(", ") || "No services selected"}</small></div><button className="outline" onClick={() => void editTitle(item)}>Edit</button><label className="replace-poster">Replace poster<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => { const image = event.currentTarget.files?.[0]; if (image) void replaceImage(item, image); event.currentTarget.value = ""; }}/></label><button className="outline delete-button" onClick={() => void removeTitle(item)}>Delete</button></article>)}</section></main>;
}
export default function App() {
  const [titles, setTitles] = useState<Title[]>([]); const [load, setLoad] = useState<"loading"|"ready"|"error">("loading");
  const [user, setUser] = useState<User | null>(null); const [authReady, setAuthReady] = useState(false); const [states, setStates] = useState<Record<string, UserTitleState>>({}); const [lists, setLists] = useState<List[]>([]); const [query, setQuery] = useState(""); const [service, setService] = useState("All services");
  const [country, setCountry] = useState(""); const [selectedServices, setSelectedServices] = useState<string[]>([]); const [newList, setNewList] = useState(""); const [notice, setNotice] = useState("");
  const isAdmin = window.location.pathname.startsWith("/admin");
  useEffect(() => { if (isAdmin) return; let active = true; getCatalogue().then((x) => { if (active) { setTitles(x); setLoad("ready"); } }).catch(() => active && setLoad("error")); return () => { active = false; }; }, [isAdmin]);
  useEffect(() => {
    if (!firebaseConfigured) return;
    let active = true; let unsubscribe = () => {};
    getAuthClient().then(async (client) => {
      const { onAuthStateChanged } = await import("firebase/auth");
      if (!active) return;
      setAuthReady(true);
      unsubscribe = onAuthStateChanged(client, (nextUser) => { setUser(nextUser); setStates({}); setLists([]); setCountry(""); setSelectedServices([]); });
    }).catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Firebase sign-in is unavailable."));
    return () => { active = false; unsubscribe(); };
  }, []);
  useEffect(() => {
    if (!user) return;
    let active = true;
    getFirestoreClient().then(async (userDb) => {
      const [s, l, profile] = await Promise.all([readTitleStates(userDb, user.uid), readLists(userDb, user.uid), getProfile(userDb, user.uid)]);
      if (!active) return;
      setStates(s); setLists(l); setCountry(String(profile.country ?? ""));
      setSelectedServices(Array.isArray(profile.preferredServices) ? profile.preferredServices.filter((service: unknown): service is string => typeof service === "string") : []);
      await saveProfile(userDb, user.uid, { displayName: user.displayName, email: user.email, photoURL: user.photoURL });
    }).catch((error: unknown) => { if (active) setNotice(error instanceof Error ? error.message : "Could not load your account data."); });
    return () => { active = false; };
  }, [user]);
  const services = useMemo(() => ["All services", ...new Set(titles.flatMap((t) => t.services))], [titles]);
  const filtered = useMemo(() => titles.filter((t) => `${t.title} ${t.overview}`.toLowerCase().includes(query.toLowerCase()) && (service === "All services" || t.services.includes(service))), [titles, query, service]);
  async function googleLogin() { try { await signInWithGoogle(); } catch (e) { setNotice(e instanceof Error ? e.message : "Sign in failed"); } }
  async function changeState(id: string, update: UserTitleState) { if (!user) { setNotice("Sign in with Google to save your watchlist."); return; } const previous = states[id]; const next = { ...previous, ...update }; setStates((old) => ({ ...old, [id]: next })); try { await saveTitleState(await getFirestoreClient(), user.uid, id, next); } catch (error) { setStates((old) => { const copy = { ...old }; if (previous) copy[id] = previous; else delete copy[id]; return copy; }); setNotice(error instanceof Error ? error.message : "Could not save this title."); } }
  async function makeList(e: FormEvent) { e.preventDefault(); if (!user || !newList.trim()) return; try { const id = await createList(await getFirestoreClient(), user.uid, newList.trim()); setLists((x) => [...x, { id, name: newList.trim(), titleIds: [] }]); setNewList(""); } catch (error) { setNotice(error instanceof Error ? error.message : "Could not create list."); } }
  async function profileSave(e: FormEvent) { e.preventDefault(); if (!user) return; try { await saveProfile(await getFirestoreClient(), user.uid, { displayName: user.displayName, email: user.email, photoURL: user.photoURL, country, preferredServices: selectedServices }); setNotice("Profile and preferences saved."); } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save your profile."); } }
  async function deleteProfile() { if (!user || !confirm("Delete your profile, ratings, favourites, and lists? This cannot be undone.")) return; try { await reauthenticateGoogle(user); await deleteAccount(await getFirestoreClient(), user); } catch (e) { setNotice(e instanceof Error ? `Could not delete account: ${e.message}` : "Could not delete account"); } }
  async function addToList(list: List, title: Title) { if (!user) return; try { await addListTitle(await getFirestoreClient(), user.uid, list.id, title.id); setLists((current) => current.map((entry) => entry.id === list.id && !entry.titleIds.includes(title.id) ? { ...entry, titleIds: [...entry.titleIds, title.id] } : entry)); setNotice(`Added ${title.title} to ${list.name}.`); } catch (error) { setNotice(error instanceof Error ? error.message : "Could not add the title to this list."); } }
  if (isAdmin) return <AdminPortal />;
  return <main className="page"><header className="topbar"><a className="brand" href="/">◉ watchlist</a><span className="tagline">Your next favourite is out there.</span><div className="user-actions">{user ? <><span className="user-name">{user.displayName}</span><button className="quiet-button" onClick={() => void signOutUser()}>Sign out</button></> : <Button className="sign-in" disabled={!firebaseConfigured || !authReady} onClick={() => void googleLogin()}>{!firebaseConfigured ? "Sign in setup needed" : authReady ? "Continue with Google" : "Loading sign-in…"}</Button>}</div></header>
    <section className="hero"><div><p className="eyebrow">THE STREAMING GUIDE</p><h1>Pick your next<br /><em>great story.</em></h1><p className="hero-copy">One place to explore, compare, and keep the titles you want to watch.</p></div><div className="hero-art" aria-hidden="true"><span>✦</span><div className="art-card art-one">TONIGHT<br /><strong>is yours</strong></div><div className="art-card art-two">▶</div></div></section>
    <section className="toolbar"><div><p className="eyebrow">EXPLORE THE CATALOGUE</p><h2>Stories worth your time</h2></div><div className="filters"><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles" aria-label="Search titles"/><select value={service} onChange={(e) => setService(e.target.value)} aria-label="Filter streaming service">{services.map((s) => <option key={s}>{s}</option>)}</select></div></section>
    {load === "loading" && <div className="state-panel"><span className="loader"/><h3>Finding something good…</h3><p>Loading the latest titles.</p></div>}{load === "error" && <div className="state-panel"><h3>Catalogue unavailable</h3><p>We couldn’t reach the catalogue. Check your connection and try again.</p><button className="outline" onClick={() => { setLoad("loading"); void getCatalogue().then((x) => { setTitles(x); setLoad("ready"); }).catch(() => setLoad("error")); }}>Try again</button></div>}
    {load === "ready" && (filtered.length ? <section className="grid" aria-label="Titles">{filtered.map((t) => { const state = states[t.id] ?? {}; return <article className="title-card" key={t.id}><div className="poster-wrap"><ImageLoader src={t.imageUrl} alt={`${t.title} poster`} /><button className={`heart ${state.favorite ? "selected" : ""}`} aria-label={state.favorite ? "Remove favourite" : "Add favourite"} onClick={() => void changeState(t.id, { favorite: !state.favorite })}>{state.favorite ? "♥" : "♡"}</button></div><div className="title-info"><div className="title-meta">{t.year}<span>·</span>{t.kind}</div><h3>{t.title}</h3><p className="overview">{t.overview || "A new story to add to your list."}</p><div className="stream-tags">{t.services.map((s) => <a key={s} href={providerSearchUrl(s, t.title)} target="_blank" rel="noreferrer">{s} ↗</a>)}</div><div className="card-controls"><select aria-label={`Rate ${t.title}`} value={state.rating ?? ""} onChange={(e) => void changeState(t.id, { rating: e.target.value ? Number(e.target.value) : null })}><option value="">Rate it</option>{[1,2,3,4,5].map((v) => <option value={v} key={v}>{"★".repeat(v)}</option>)}</select><select aria-label={`Set status for ${t.title}`} value={state.status ?? ""} onChange={(e) => void changeState(t.id, { status: (e.target.value || null) as UserTitleState["status"] })}><option value="">Add to list</option><option value="planned">Want to watch</option><option value="watched">Watched</option></select></div>{user && lists.length > 0 && <select aria-label={`Add ${t.title} to a personal list`} defaultValue="" onChange={(e) => { const l = lists.find((x) => x.id === e.target.value); if (l) void addToList(l, t); e.currentTarget.value = ""; }}><option value="">Add to a custom list</option>{lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>}</div></article>; })}</section> : <div className="state-panel"><div className="empty-mark">✦</div><h3>{titles.length ? "No titles match those filters" : "Your catalogue is taking shape"}</h3><p>{titles.length ? "Try a different title or streaming service." : "Newly published titles will appear here. Check back soon."}</p></div>)}
    {user && <section className="account-panel"><div><p className="eyebrow">YOUR SPACE</p><h2>Personalise your watchlist</h2><p className="muted">Your ratings, favourites, and lists stay private to your account.</p></div><form onSubmit={profileSave} className="profile-form"><label>Country (optional)<input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Add your country" /></label><fieldset><legend>My streaming services</legend><div className="service-options">{["Netflix", "Prime Video", "Disney+ Hotstar", "JioHotstar", "Apple TV+", "Zee5", "SonyLIV"].map((x) => <label key={x}><input type="checkbox" checked={selectedServices.includes(x)} onChange={(e) => setSelectedServices((v) => e.target.checked ? [...v, x] : v.filter((s) => s !== x))}/>{x}</label>)}</div></fieldset><button className="primary-button">Save preferences</button></form><form className="list-form" onSubmit={makeList}><label>Create a personal list<input value={newList} onChange={(e) => setNewList(e.target.value)} placeholder="Weekend picks" maxLength={80}/></label><button className="outline">Create list</button></form>{lists.length > 0 && <div className="saved-lists"><h3>Your lists</h3>{lists.map((list) => <div className="saved-list" key={list.id}><strong>{list.name}</strong><span>{list.titleIds.length ? list.titleIds.map((id) => titles.find((title) => title.id === id)?.title ?? "Removed title").join(" · ") : "No titles added yet"}</span></div>)}</div>}<button className="danger-link" onClick={() => void deleteProfile()}>Delete my account and data</button></section>}
    {notice && <div className="toast" role="status">{notice}<button onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}<footer className="footer"><a href="/">watchlist</a><span>Explore freely. Save what matters.</span></footer>
  </main>;
}
