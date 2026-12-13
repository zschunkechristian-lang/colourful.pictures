import { useEffect, useState } from "react";
import { Blocks } from "../../site/components/Blocks";
import { Cursor, Nav } from "../../site/components/Shell";
import "../../site/styles/fonts.css";
import "../../site/styles/site.css";

export default function Page() {
  // /blocks?tune shows the sliders. Read after mounting: the prerendered page has no query.
  const [tune, setTune] = useState<boolean>();
  useEffect(() => setTune(new URLSearchParams(location.search).has("tune")), []);

  return (
    <body>
      <div>
        <Cursor />
        <div className="frame">
          <Nav current="/blocks" />
          <main className="content blocks">
            <h1 className="sr-only">blocks</h1>
            {tune !== undefined && <Blocks tune={tune} />}
          </main>
        </div>
      </div>
    </body>
  );
}
