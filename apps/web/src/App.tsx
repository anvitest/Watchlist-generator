import { ImageLoader } from "./components/ImageLoader";
import { AdminUpload } from "./components/AdminUpload";
import "./App.css";

const titles = [
  {
    title: "The Grand Budapest Hotel",
    year: 2014,
    image:
      "https://images.unsplash.com/photo-1489599849927-2ee91cede3ba",
  },
  {
    title: "Into the Wild",
    year: 2007,
    image:
      "https://images.unsplash.com/photo-1470770841072-f978cf4d019e",
  },
  {
    title: "The Secret Life",
    year: 2013,
    image:
      "https://images.unsplash.com/photo-1478720568477-152d9b164e26",
  },
  {
    title: "Night at the Museum",
    year: 2006,
    image:
      "https://images.unsplash.com/photo-1519608487953-e999c86e7455",
  },
];

export default function App() {
  if (window.location.pathname.replace(/\/+$/, "") === "/admin") {
    return <AdminUpload />;
  }

  return (
    <main className="page">
      <header className="header">
        <a className="brand" href="/">reelgood</a>
        <span className="tagline">Find something worth watching</span>
      </header>

      <section className="intro">
        <p className="eyebrow">DISCOVER</p>
        <h1>What are you in the mood for?</h1>
        <p>Browse titles, save your favourites, and find where to watch.</p>
      </section>

      <section className="catalogue" aria-label="Featured titles">
        {titles.map((item) => (
          <article className="card" key={item.title}>
            <ImageLoader
              src={item.image}
              alt={`${item.title} poster`}
            />
            <div className="card-info">
              <h2>{item.title}</h2>
              <p>{item.year} · Movie</p>
              <button type="button">＋ Watchlist</button>
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}