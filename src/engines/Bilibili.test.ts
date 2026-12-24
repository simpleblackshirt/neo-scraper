import { ScrapeResults } from "../ScrapeEngine.js";
import { scrapeElementFixture, scrapeFixture } from "../test/fixture.js";
import { upgradeBiliImageUrl } from "./Bilibili.js";

test("upgradeBiliImageUrl", () => {
  expect(upgradeBiliImageUrl("https://i0.hdslb.com/bfs/new_dyn/x.png@380w_560h_1e_1c.webp")).toBe(
    "https://i0.hdslb.com/bfs/new_dyn/x.png",
  );
  expect(upgradeBiliImageUrl("https://i0.hdslb.com/bfs/new_dyn/x.jpg@1052w_!web-dynamic.webp")).toBe(
    "https://i0.hdslb.com/bfs/new_dyn/x.jpg",
  );
  expect(upgradeBiliImageUrl("//i1.hdslb.com/bfs/new_dyn/x.jpg@264w_264h_1e_1c.avif")).toBe(
    "//i1.hdslb.com/bfs/new_dyn/x.jpg",
  );
  // Older album renditions end without an explicit format.
  expect(upgradeBiliImageUrl("//album.biliimg.com/bfs/new_dyn/x.png@1416w_798h_1c")).toBe(
    "//album.biliimg.com/bfs/new_dyn/x.png",
  );
  expect(upgradeBiliImageUrl("https://i0.hdslb.com/bfs/new_dyn/x.png")).toBe("https://i0.hdslb.com/bfs/new_dyn/x.png");
  // Query strings keep the url intact (no rendition suffix at the end).
  expect(upgradeBiliImageUrl("https://i0.hdslb.com/bfs/new_dyn/x.png?avif=1")).toBe(
    "https://i0.hdslb.com/bfs/new_dyn/x.png?avif=1",
  );
  // A suffix without digits is no rendition (e.g. a lookalike query tail).
  expect(upgradeBiliImageUrl("https://i0.hdslb.com/bfs/new_dyn/x.png?foo=bar@baz")).toBe(
    "https://i0.hdslb.com/bfs/new_dyn/x.png?foo=bar@baz",
  );
});

// Real page shape of https://www.bilibili.com/opus/781877901453688913,
// distilled from the fetched HTML (state payload present) and the live DOM
// (state script removed after hydration). See SzuruImporter
// docs/plan/20261219-bilibili-support/dom-notes/bilibili.md.

const opusStateScript = `<script>window.__INITIAL_STATE__={"bmgDefDomain":"","isMac":false,"modern":true,"id":"781877901453688913","detail":{"id_str":"781877901453688913","type":0,"basic":{"comment_id_str":"234461070","comment_type":11,"rid_str":"234461070","title":"柚黧Yoona的动态 - 哔哩哔哩","uid":"33715929"},"modules":[{"module_type":"MODULE_TYPE_AUTHOR","module_author":{"type":"AUTHOR_TYPE_NORMAL","face":"https://i0.hdslb.com/bfs/face/aa23b1ac846be09c7ddd9cd7dfdb311d25e5196b.jpg","name":"柚黧Yoona","mid":33715929,"jump_url":"//space.bilibili.com/33715929","pub_ts":"1680883535"}},{"module_type":"MODULE_TYPE_CONTENT","module_content":{"paragraphs":[{"para_type":1,"text":{"nodes":[{"type":"TEXT_NODE_TYPE_WORD","word":{"words":"失忆时就一直陪伴我的妈（首六）"}}]}},{"para_type":2,"pic":{"pics":[{"url":"https://i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png","width":1700,"height":2500}]}}]}},{"module_type":"MODULE_TYPE_STAT","module_stat":{"like":{"count":47}}}]}};</script>`;

const opusAlbumHtml = `<div class="opus-module-author">
    <div class="opus-module-author__name" style="color:#FB7299;">柚黧Yoona</div>
  </div>
  <div class="opus-module-content opus-paragraph-children">
    <p>失忆时就一直陪伴我的妈（首六）</p>
    <div class="opus-para-pic">
      <div class="bili-album">
        <div class="bili-album__preview single">
          <div class="bili-album__preview__picture">
            <div class="bili-album__preview__picture__img b-img">
              <picture class="b-img__inner">
                <source type="image/avif" srcset="//i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png@380w_560h_1e_1c.avif">
                <source type="image/webp" srcset="//i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png@380w_560h_1e_1c.webp">
                <img src="//i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png@380w_560h_1e_1c.webp" loading="lazy">
              </picture>
            </div>
          </div>
        </div>
        <div class="bili-album__watch" style="display:none;">
          <div class="bili-album__watch__control"></div>
          <div class="bili-album__watch__content"></div>
        </div>
      </div>
    </div>
  </div>`;

function opusPageHtml(stateScript: string | undefined, bodyExtra: string): string {
  return `<html><body><div id="app"><div class="opus-detail"><div class="bili-opus-view">
    ${stateScript ?? ""}
    ${opusAlbumHtml}
    ${bodyExtra ?? ""}
  </div></div></div></body></html>`;
}

describe("get opus post from state payload (fixture)", () => {
  const pageUrl = "https://www.bilibili.com/opus/781877901453688913";
  const html = opusPageHtml(
    opusStateScript,
    `<img src="https://i0.hdslb.com/bfs/face/aa23b1ac846be09c7ddd9cd7dfdb311d25e5196b.jpg@96w_96h_1c_1s.webp">`,
  );
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, html);
  });

  it("should find exactly one post (the album image)", () => {
    expect(res.posts.length).toBe(1);
  });

  it("should strip the rendition suffix for the original upload", () => {
    expect(res.posts[0].contentUrl).toBe(
      "https://i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    );
  });

  it("should not scrape the avatar", () => {
    expect(res.posts.find((x) => x.contentUrl.indexOf("face") != -1)).toBeUndefined();
  });

  it("should have the author as artist tag with the space profile url", () => {
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("柚黧yoona", "https://space.bilibili.com/33715929");
  });

  it("should have the canonical opus url as source and pageUrl", () => {
    expect(res.posts[0]).toHaveSource(pageUrl);
    expect(res.posts[0].pageUrl).toBe(pageUrl);
  });

  it("should upload from client-fetched content and declare the bilibili referer", () => {
    expect(res.posts[0].uploadMode).toBe("content");
    expect(res.posts[0].referrer).toBe("https://www.bilibili.com/");
  });
});

describe("get opus post from the hydrated DOM (fixture)", () => {
  // Live pages remove the state script after hydration; metadata then comes
  // from the rendered modules (no uid - no profile url).
  const pageUrl = "https://www.bilibili.com/opus/781877901453688913";
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, opusPageHtml(undefined, ""));
  });

  it("should find the album image at full res", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    );
  });

  it("should have the author from the rendered author module", () => {
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
  });

  it("should have the canonical opus url as source", () => {
    expect(res.posts[0]).toHaveSource(pageUrl);
  });
});

describe("get topic tags from state and DOM (fixture)", () => {
  const topicState = opusStateScript.replace(
    `"modules":[{"module_type":"MODULE_TYPE_AUTHOR"`,
    `"modules":[{"module_type":"MODULE_TYPE_TOPIC","module_topic":{"id":1,"name":"明日方舟","jump_url":"//www.bilibili.com/v/topic/1"}},{"module_type":"MODULE_TYPE_AUTHOR"`,
  );
  const pageUrl = "https://www.bilibili.com/opus/781877901453688913";

  it("should add the state topic as a tag", () => {
    const res = scrapeFixture(pageUrl, opusPageHtml(topicState, ""));
    expect(res.posts[0]).toHaveTag("明日方舟");
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
  });

  it("should add the rendered topic chip as a tag", () => {
    const html = opusPageHtml(undefined, `<a class="opus-module-topic" href="javascript:;">#明日方舟#</a>`);
    const res = scrapeFixture(pageUrl, html);
    expect(res.posts[0]).toHaveTag("明日方舟");
  });
});

// Real page shape of https://www.bilibili.com/opus/1252673082187841559
// (multi-image album grid).

describe("get multi-image opus album (fixture)", () => {
  const pageUrl = "https://www.bilibili.com/opus/1252673082187841559";
  const html = `<html><body><div class="opus-detail"><div class="bili-opus-view">
    ${opusStateScript}
    <div class="opus-module-content opus-paragraph-children">
      <div class="opus-para-pic">
        <div class="bili-album">
          <div class="bili-album__preview grid2">
            <div class="bili-album__preview__picture"><div class="b-img"><picture class="b-img__inner">
              <source type="image/avif" srcset="//i1.hdslb.com/bfs/new_dyn/0c5e6957c39646cc6e21d2ad5f6a76f833715929.jpg@264w_264h_1e_1c.avif">
              <img src="//i1.hdslb.com/bfs/new_dyn/0c5e6957c39646cc6e21d2ad5f6a76f833715929.jpg@264w_264h_1e_1c.webp">
            </picture></div></div>
            <div class="bili-album__preview__picture"><div class="b-img"><picture class="b-img__inner">
              <img src="//i1.hdslb.com/bfs/new_dyn/0d64ac412324b0e961fb3e42306a9c3033715929.jpg@264w_264h_1e_1c.webp">
            </picture></div></div>
            <div class="bili-album__preview__picture"><div class="b-img"><picture class="b-img__inner">
              <img src="//i1.hdslb.com/bfs/new_dyn/e529ef45198562d7eb7f4c711584eac933715929.jpg@264w_264h_1e_1c.webp">
            </picture></div></div>
            <div class="bili-album__preview__picture"><div class="b-img"><picture class="b-img__inner">
              <img src="//i1.hdslb.com/bfs/new_dyn/435efa6d90654fc717cc57bb44ba28a333715929.jpg@264w_264h_1e_1c.webp">
            </picture></div></div>
          </div>
        </div>
      </div>
    </div>
  </div></div></body></html>`;
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, html);
  });

  it("should find one post per album image", () => {
    expect(res.posts.length).toBe(4);
  });

  it("should dedupe the avif/webp/img rendition variants onto the originals", () => {
    expect(res.posts.map((x) => x.contentUrl)).toEqual([
      "https://i1.hdslb.com/bfs/new_dyn/0c5e6957c39646cc6e21d2ad5f6a76f833715929.jpg",
      "https://i1.hdslb.com/bfs/new_dyn/0d64ac412324b0e961fb3e42306a9c3033715929.jpg",
      "https://i1.hdslb.com/bfs/new_dyn/e529ef45198562d7eb7f4c711584eac933715929.jpg",
      "https://i1.hdslb.com/bfs/new_dyn/435efa6d90654fc717cc57bb44ba28a333715929.jpg",
    ]);
  });
});

// Real page shape of https://www.bilibili.com/opus/1187993967076048935
// (pure-image dynamic: the pic lives in the top album module, not in the
// content paragraphs; its DOM renders outside .opus-module-content).

describe("get pure-image dynamic from top album (fixture)", () => {
  const pageUrl = "https://www.bilibili.com/opus/1187993967076048935";
  const html = `<html><body><div class="opus-detail"><div class="bili-opus-view">
    <div class="opus-module-top">
      <div class="opus-module-top__display">
        <div class="opus-module-top__album">
          <div class="opus-module-top__album__cover">
            <div class="b-img"><picture class="b-img__inner">
              <img src="//i1.hdslb.com/bfs/new_dyn/f12ccdec23d81225a0026041e09774fc645769214.jpg@1416w_798h_1c.webp">
            </picture></div>
          </div>
        </div>
      </div>
    </div>
    <div class="opus-module-author"><div class="opus-module-author__name">Session小胡</div></div>
  </div></div></body></html>`;
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, html);
  });

  it("should find the top album image at full res", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://i1.hdslb.com/bfs/new_dyn/f12ccdec23d81225a0026041e09774fc645769214.jpg",
    );
  });

  it("should have the author from the rendered module", () => {
    expect(res.posts[0]).toHaveTag("session小胡", "artist");
  });
});

// Real page shape of https://www.bilibili.com/opus/897286945233698817:
// older dynamics host their art on album.biliimg.com instead of the
// i0.hdslb.com CDN, and the album DOM renders a formatless rendition
// suffix (no trailing .webp/.avif). The state pic carries the bare
// original. https://www.bilibili.com/opus/880635245365297187 is the same
// shape with a .jpg.

const biliimgStateScript = `<script>window.__INITIAL_STATE__={"bmgDefDomain":"","isMac":false,"modern":true,"id":"897286945233698817","detail":{"id_str":"897286945233698817","type":0,"basic":{"comment_type":11,"comment_id_str":"307991363","title":"柚黧Yoona的动态 - 哔哩哔哩","uid":"33715929"},"modules":[{"module_type":"MODULE_TYPE_TOP","module_top":{"display":{"type":1,"album":{"pics":[{"url":"https://album.biliimg.com/bfs/new_dyn/276da2e4b5d3abdc8dd00debda16f2d433715929.png","width":2200,"height":3200}]}}}},{"module_type":"MODULE_TYPE_AUTHOR","module_author":{"type":"AUTHOR_TYPE_NORMAL","face":"https://i0.hdslb.com/bfs/face/aa23b1ac846be09c7ddd9cd7dfdb311d25e5196b.jpg","name":"柚黧Yoona","mid":33715929,"jump_url":"//space.bilibili.com/33715929"}},{"module_type":"MODULE_TYPE_CONTENT","module_content":{"paragraphs":[{"para_type":1,"pic":{"pics":[]}}]}}]}};</script>`;

const biliimgAlbumHtml = `<div class="opus-module-top">
    <div class="opus-module-top__display">
      <div class="opus-module-top__album">
        <div class="opus-module-top__album__cover">
          <div class="b-img"><picture class="b-img__inner">
            <img src="//album.biliimg.com/bfs/new_dyn/276da2e4b5d3abdc8dd00debda16f2d433715929.png@1416w_798h_1c">
          </picture></div>
        </div>
      </div>
    </div>
  </div>
  <div class="opus-module-author"><div class="opus-module-author__name">柚黧Yoona</div></div>`;

describe("get opus art hosted on album.biliimg.com (fixture)", () => {
  const pageUrl = "https://www.bilibili.com/opus/897286945233698817";
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, `<html><body><div class="opus-detail"><div class="bili-opus-view">${biliimgAlbumHtml}</div></div></body></html>`);
  });

  it("should strip the formatless rendition suffix for the original upload", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://album.biliimg.com/bfs/new_dyn/276da2e4b5d3abdc8dd00debda16f2d433715929.png",
    );
  });

  it("should have the author from the rendered module and the canonical source", () => {
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveSource(pageUrl);
  });
});

describe("get biliimg art from the state payload backstop (fixture)", () => {
  // No album in the DOM (the backstop path): the state's album pic must be
  // accepted on the biliimg host too.
  const pageUrl = "https://www.bilibili.com/opus/897286945233698817";
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, `<html><body><div class="opus-detail"><div class="bili-opus-view">${biliimgStateScript}</div></div></body></html>`);
  });

  it("should find the state album pic at its bare original url", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://album.biliimg.com/bfs/new_dyn/276da2e4b5d3abdc8dd00debda16f2d433715929.png",
    );
  });

  it("should have the state author as artist tag with the space profile url", () => {
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("柚黧yoona", "https://space.bilibili.com/33715929");
  });
});

describe("reject opus page chrome images (fixture)", () => {
  const pageUrl = "https://www.bilibili.com/opus/781877901453688913";
  const html = `<html><body><div class="opus-detail"><div class="bili-opus-view">
    <img src="//i0.hdslb.com/bfs/banner/1cd72ffeb8fb931fa51e641a486d9e95b5ffa8c5.png">
    <img src="//i1.hdslb.com/bfs/face/aa23b1ac846be09c7ddd9cd7dfdb311d25e5196b.jpg@96w_96h_1c_1s.webp">
    <img src="https://i0.hdslb.com/bfs/vip/ca7726b7e56549c411289594a40ef4cce5478d98.png@120w_68h.webp">
    <img src="//i0.hdslb.com/bfs/static/jinkela/video/asserts/22-coin-ani.png">
    <img src="//album.biliimg.com/bfs/face/aa23b1ac846be09c7ddd9cd7dfdb311d25e5196b.jpg@96w_96h_1c.webp">
  </div></div></body></html>`;

  it("should find no posts from page chrome", () => {
    const res = scrapeFixture(pageUrl, html);
    expect(res.posts.length).toBe(0);
  });
});

describe("skip non-opus bilibili pages (fixture)", () => {
  it("should not scrape the space profile root", () => {
    const res = scrapeFixture(
      "https://space.bilibili.com/33715929",
      `<img src="https://i0.hdslb.com/bfs/new_dyn/x.png">`,
    );
    expect(res.posts.length).toBe(0);
  });

  it("should not scrape video watch pages", () => {
    const res = scrapeFixture(
      "https://www.bilibili.com/video/BV1abc",
      `<img src="https://i0.hdslb.com/bfs/new_dyn/x.png">`,
    );
    expect(res.posts.length).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Element grabs (context menu). Structures from live probes (2026-12-19):
// collapsed album preview, expanded in-album lightbox (.bili-album__watch),
// full-screen PhotoSwipe viewer (.pswp) and the space gallery grid.
// ---------------------------------------------------------------------------

describe("element grab: collapsed album preview image", () => {
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeElementFixture(
      "https://www.bilibili.com/opus/781877901453688913",
      opusPageHtml(undefined, ""),
      ".bili-album__preview__picture__img img",
    );
  });

  it("resolves to the whole opus post (all album images)", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    );
  });

  it("carries the author and canonical source", () => {
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveSource("https://www.bilibili.com/opus/781877901453688913");
    expect(res.posts[0].pageUrl).toBe("https://www.bilibili.com/opus/781877901453688913");
  });
});

describe("element grab: expanded in-album lightbox", () => {
  // The lightbox shows the viewed image at @1052w_!web-dynamic; the filmstrip
  // track holds every thumbnail and must not leak in.
  const html = `<html><body><div class="opus-detail"><div class="bili-opus-view">
    ${opusAlbumHtml.replace(
      `<div class="bili-album__watch__content"></div>`,
      `<div class="bili-album__watch__content"><img src="//i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png@1052w_!web-dynamic.webp"></div>
      <div class="bili-album__watch__track__slider">
        <div class="bili-album__watch__track__item active"><img src="//i0.hdslb.com/bfs/new_dyn/other1.jpg@128w_128h_1e_1c.webp"></div>
      </div>`,
    )}
  </div></div></body></html>`;

  it("grabs only the viewed image at full res", () => {
    const res = scrapeElementFixture(
      "https://www.bilibili.com/opus/781877901453688913",
      html,
      ".bili-album__watch__content img",
    );
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    );
    expect(res.posts.find((p) => p.contentUrl.indexOf("other1") != -1)).toBeUndefined();
  });

  it("carries metadata from the underlying opus page", () => {
    const res = scrapeElementFixture(
      "https://www.bilibili.com/opus/781877901453688913",
      html,
      ".bili-album__watch__content img",
    );
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveSource("https://www.bilibili.com/opus/781877901453688913");
  });
});

describe("element grab: full-screen PhotoSwipe viewer", () => {
  // .pswp attaches to <body>, outside the opus root; the current slide's img
  // is already at the original rendition.
  const html = `<html><body><div class="opus-detail"><div class="bili-opus-view">
    ${opusAlbumHtml}
  </div></div>
  <section class="pswp pswp--open">
    <div class="pswp__scroll-wrap">
      <div class="pswp__container">
        <div class="pswp__item"></div>
        <div class="pswp__item"><div class="pswp__zoom-wrap"><img class="pswp__img" src="https://i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png"></div></div>
        <div class="pswp__item"></div>
      </div>
    </div>
  </section></body></html>`;

  it("grabs the viewed slide at its original rendition", () => {
    const res = scrapeElementFixture("https://www.bilibili.com/opus/781877901453688913", html, ".pswp__img");
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://i0.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    );
  });

  it("carries metadata from the underlying opus page", () => {
    const res = scrapeElementFixture("https://www.bilibili.com/opus/781877901453688913", html, ".pswp__img");
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveSource("https://www.bilibili.com/opus/781877901453688913");
  });
});

// Gallery listing: space.bilibili.com/<uid>/upload/opus. Card shape per the
// B站图文多图标识 userscript (.opus-card, .opus-card__cover, a[href*="/opus/"]);
// anchors may wrap the cover or sit beside it, so cards are resolved by
// permalink proximity.

const galleryHtml = `<html><head><title>柚黧Yoona的个人空间-柚黧Yoona个人主页-哔哩哔哩视频</title></head><body>
  <div class="space-header"><img src="//i1.hdslb.com/bfs/face/aa23b1ac846be09c7ddd9cd7dfdb311d25e5196b.jpg@96w_96h_1c_1s.webp"></div>
  <div class="card-list">
    <div class="opus-card">
      <a href="//www.bilibili.com/opus/1252673082187841559" class="opus-card__cover">
        <img src="//i1.hdslb.com/bfs/new_dyn/0c5e6957c39646cc6e21d2ad5f6a76f833715929.jpg@264w_264h_1e_1c.webp">
      </a>
      <a href="//www.bilibili.com/opus/1252673082187841559"><span>整点小东西</span></a>
    </div>
    <div class="opus-card">
      <div class="opus-card__cover"><img src="//i1.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png@380w_560h_1e_1c.webp"></div>
      <a href="https://www.bilibili.com/opus/781877901453688913"><span>失忆时就一直陪伴我的妈（首六）</span></a>
    </div>
  </div>
  </body></html>`;

describe("gallery document grab (fixture)", () => {
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture("https://space.bilibili.com/33715929/upload/opus", galleryHtml);
  });

  it("finds one post per card cover at full res", () => {
    expect(res.posts.map((x) => x.contentUrl)).toEqual([
      "https://i1.hdslb.com/bfs/new_dyn/0c5e6957c39646cc6e21d2ad5f6a76f833715929.jpg",
      "https://i1.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    ]);
  });

  it("sources every post to its own opus permalink", () => {
    expect(res.posts[0]).toHaveSource("https://www.bilibili.com/opus/1252673082187841559");
    expect(res.posts[0].pageUrl).toBe("https://www.bilibili.com/opus/1252673082187841559");
    expect(res.posts[1]).toHaveSource("https://www.bilibili.com/opus/781877901453688913");
  });

  it("tags every post with the space owner as artist (name from the title, profile url from the path uid)", () => {
    for (const post of res.posts) {
      expect(post).toHaveTag("柚黧yoona", "artist");
      expect(post).toHaveTagProfileUrl("柚黧yoona", "https://space.bilibili.com/33715929");
    }
  });

  it("does not scrape the space header avatar", () => {
    expect(res.posts.find((p) => p.contentUrl.indexOf("face") != -1)).toBeUndefined();
  });

  it("uploads from client-fetched content with the bilibili referer", () => {
    expect(res.posts.every((p) => p.uploadMode == "content")).toBe(true);
    expect(res.posts.every((p) => p.referrer == "https://www.bilibili.com/")).toBe(true);
  });
});

describe("gallery document grab without a matching title (fixture)", () => {
  // Risk control or an unexpected title shape: posts still resolve, the
  // artist tag is simply absent (a uid-only tag name would be noise).
  const html = galleryHtml.replace(
    "<title>柚黧Yoona的个人空间-柚黧Yoona个人主页-哔哩哔哩视频</title>",
    "<title>哔哩哔哩 (゜-゜)つロ 干杯~-bilibili</title>",
  );
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture("https://space.bilibili.com/33715929/upload/opus", html);
  });

  it("still finds the card posts", () => {
    expect(res.posts.length).toBe(2);
  });

  it("carries no artist tag", () => {
    expect(res.posts.every((p) => p.tags.length == 0)).toBe(true);
  });
});

describe("gallery card hosting on album.biliimg.com (fixture)", () => {
  // Older cards render their cover on the biliimg CDN with a formatless
  // rendition suffix; the card upgrade must reach the original there too.
  const html = galleryHtml.replace(
    `//i1.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png@380w_560h_1e_1c.webp`,
    `//album.biliimg.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png@380w_560h_1c`,
  );

  it("upgrades the card cover to its original biliimg url", () => {
    const res = scrapeFixture("https://space.bilibili.com/33715929/upload/opus", html);
    expect(res.posts.map((x) => x.contentUrl)).toContain(
      "https://album.biliimg.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    );
    expect(res.posts.find((p) => p.contentUrl.indexOf("afbde90f") != -1)).toHaveSource(
      "https://www.bilibili.com/opus/781877901453688913",
    );
  });
});

describe("gallery artist from the en-locale title (fixture)", () => {
  // Live format (2026-12-19, /en/ locale): the name leads the first segment,
  // with " Articles" as the route suffix instead of 的个人空间.
  const html = galleryHtml.replace(
    "<title>柚黧Yoona的个人空间-柚黧Yoona个人主页-哔哩哔哩视频</title>",
    "<title>柚黧Yoona Articles - 柚黧Yoona Column Posts - Collection - Bilibili Video</title>",
  );
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture("https://space.bilibili.com/33715929/upload/opus", html);
  });

  it("parses the artist from the en-locale title with the space profile url", () => {
    for (const post of res.posts) {
      expect(post).toHaveTag("柚黧yoona", "artist");
      expect(post).toHaveTagProfileUrl("柚黧yoona", "https://space.bilibili.com/33715929");
    }
  });
});

describe("gallery artist from the rendered header (fixture)", () => {
  // Locale-independent: .nickname carries the name on loaded pages whatever
  // the title language - here the title matches no known format.
  const html = galleryHtml
    .replace("<title>柚黧Yoona的个人空间-柚黧Yoona个人主页-哔哩哔哩视频</title>", "<title>UNKNOWN_TITLE_FORMAT</title>")
    .replace('<div class="space-header">', '<div class="space-header"><div class="nickname">柚黧Yoona</div>');
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture("https://space.bilibili.com/33715929/upload/opus", html);
  });

  it("parses the artist from .nickname with the space profile url", () => {
    for (const post of res.posts) {
      expect(post).toHaveTag("柚黧yoona", "artist");
      expect(post).toHaveTagProfileUrl("柚黧yoona", "https://space.bilibili.com/33715929");
    }
  });
});

describe("gallery element grab (fixture)", () => {
  it("resolves a wrapped cover to its card post", () => {
    const res = scrapeElementFixture(
      "https://space.bilibili.com/33715929/upload/opus",
      galleryHtml,
      "img[src*='0c5e6957']",
    );
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://i1.hdslb.com/bfs/new_dyn/0c5e6957c39646cc6e21d2ad5f6a76f833715929.jpg",
    );
    expect(res.posts[0]).toHaveSource("https://www.bilibili.com/opus/1252673082187841559");
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("柚黧yoona", "https://space.bilibili.com/33715929");
  });

  it("resolves a sibling cover (anchor beside the image) to its card post", () => {
    const res = scrapeElementFixture(
      "https://space.bilibili.com/33715929/upload/opus",
      galleryHtml,
      "img[src*='afbde90f']",
    );
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe(
      "https://i1.hdslb.com/bfs/new_dyn/afbde90f97f3a2c7fb01d35e18eda33d33715929.png",
    );
    expect(res.posts[0]).toHaveSource("https://www.bilibili.com/opus/781877901453688913");
    expect(res.posts[0]).toHaveTag("柚黧yoona", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("柚黧yoona", "https://space.bilibili.com/33715929");
  });

  it("yields nothing for non-media targets outside cards", () => {
    const res = scrapeElementFixture("https://space.bilibili.com/33715929/upload/opus", galleryHtml, ".space-header");
    expect(res.posts.length).toBe(0);
  });
});
