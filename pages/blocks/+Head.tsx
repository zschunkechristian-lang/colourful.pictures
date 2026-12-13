import { Seo } from "../../site/components/Seo";

export const Head = () => (
  <>
    {/* a sketch for now: kept out of search engines and the sitemap */}
    <Seo title="blocks" path="/blocks" noindex />
    <script
      dangerouslySetInnerHTML={{
        __html: `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}document.documentElement.classList.add("js")`,
      }}
    />
    <link rel="icon" href="/assets/favicon_Hbj8jU66HfCXfbngKsu24.ico" />
  </>
);
