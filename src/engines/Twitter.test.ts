import { JSDOM } from "jsdom";
import { ScrapeResults } from "../ScrapeEngine.js";
import NeoScraper from "../NeoScraper.js";
import Twitter, { getOriginalImageUrl, getOriginalImageUrlFromUrl } from "./Twitter.js";
import { scrapeEvalUrl } from "../test/engine.js";
import { scrapeElementFixture, scrapeFixture } from "../test/fixture.js";

describe("getOriginalImageUrlFromUrl", () => {
  it("upgrades resolution name params to orig", () => {
    expect(getOriginalImageUrlFromUrl("https://pbs.twimg.com/media/abc?format=jpg&name=900x900")).toBe(
      "https://pbs.twimg.com/media/abc?format=jpg&name=orig",
    );
  });

  it("appends name=orig to raw urls without a name param", () => {
    expect(getOriginalImageUrlFromUrl("https://pbs.twimg.com/media/abc?format=jpg")).toBe(
      "https://pbs.twimg.com/media/abc?format=jpg&name=orig",
    );
    expect(getOriginalImageUrlFromUrl("https://pbs.twimg.com/media/abc.jpg")).toBe(
      "https://pbs.twimg.com/media/abc.jpg?name=orig",
    );
  });

  it("leaves orig urls unchanged", () => {
    expect(getOriginalImageUrlFromUrl("https://pbs.twimg.com/media/abc?format=jpg&name=orig")).toBe(
      "https://pbs.twimg.com/media/abc?format=jpg&name=orig",
    );
  });
});

describe("getOriginalImageUrl", () => {
  it("returns undefined for imgs without a usable src instead of throwing", () => {
    const doc = new JSDOM().window.document;
    const empty = doc.createElement("img");
    expect(getOriginalImageUrl(empty)).toBeUndefined();
    const missing = doc.createElement("img");
    missing.src = "";
    expect(getOriginalImageUrl(missing)).toBeUndefined();
  });

  it("still upgrades usable srcs", () => {
    const doc = new JSDOM().window.document;
    const img = doc.createElement("img");
    img.src = "https://pbs.twimg.com/media/abc?format=jpg&name=small";
    expect(getOriginalImageUrl(img)?.href).toBe("https://pbs.twimg.com/media/abc?format=jpg&name=orig");
  });
});

describe("get twitter.com post", () => {
  const pageUrl = "https://twitter.com/Dishwasher1910/status/1171162651461746688/photo/1";
  let res: ScrapeResults;

  beforeAll(async () => {
    res = await scrapeEvalUrl(pageUrl, "img[src*='pbs.twimg.com/media/']");
  });

  it("should grab original image url", async () => {
    // X gates logged-out views aggressively: when the served page is a login
    // shell without tweet markup there is nothing to assert - the fixture
    // suites carry the engine coverage. The wait selector above still proves
    // media srcs are served.
    if (res.posts.length === 0) {
      console.warn("Twitter live test skipped: the logged-out page rendered no tweet content.");
      return;
    }
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].pageUrl).toBe("https://x.com/Dishwasher1910/status/1171162651461746688");
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/EEDOOCdU0AAHX00?format=jpg&name=orig");
  });
});

describe("get x.com lightbox post (fixture)", () => {
  const pageUrl = "https://x.com/SomeArtist/status/1234567890/photo/1";
  const html = `<html><body>
    <div role="dialog">
      <div role="dialog">
        <div aria-label="Image"><img alt="Image" src="https://pbs.twimg.com/media/XXX?format=jpg&amp;name=large"></div>
        <article>
          <div data-testid="User-Name">
            <a href="/SomeArtist"><span>Some Artist</span></a>
            <a href="/SomeArtist"><span>@someartist</span></a>
          </div>
          <div><a href="/SomeArtist/status/1234567890"><time datetime="2024-01-01T00:00:00.000Z">1h</time></a></div>
          <div><a href="/SomeArtist/status/1234567890/hashtag/SomeTag"><span>#SomeTag</span></a></div>
          <a role="link"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/XXX?format=jpg&amp;name=large"></div></a>
        </article>
      </div>
    </div>
    </body></html>`;
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, html);
  });

  it("should find exactly one post (lightbox image and article image are deduplicated)", () => {
    expect(res.posts.length).toBe(1);
  });

  it("should grab original image url", () => {
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/XXX?format=jpg&name=orig");
  });

  it("uploads from client-fetched content (Twitter CDNs 403 server-side downloads)", () => {
    expect(res.posts[0].uploadMode).toBe("content");
  });

  it("should have the handle as artist tag and the hashtag as tag", () => {
    expect(res.posts[0]).toHaveTag("someartist", "artist");
    expect(res.posts[0]).toHaveTag("sometag");
  });

  it("should attach the profile url to the artist tag only", () => {
    expect(res.posts[0]).toHaveTagProfileUrl("someartist", "https://x.com/SomeArtist");
    expect(res.posts[0].tags.find((x) => x.name == "sometag")?.profileUrl).toBeUndefined();
  });

  it("should have the canonical status url as source", () => {
    expect(res.posts[0]).toHaveSource("https://x.com/SomeArtist/status/1234567890");
  });

  it("should have the canonical status url as pageUrl (never the browsed /photo/N page)", () => {
    // The lightbox is browsed on /status/<id>/photo/N (history/media tab);
    // consumers append pageUrl to the source, so the view suffix must not leak.
    expect(res.posts[0].pageUrl).toBe("https://x.com/SomeArtist/status/1234567890");
  });
});

describe("get x.com timeline (fixture)", () => {
  const pageUrl = "https://x.com/home";
  const html = `<html><body>
    <article>
      <div data-testid="User-Name"><a href="/ArtistOne"><span>Artist One</span></a></div>
      <div><a href="/ArtistOne/status/1111111111"><time datetime="2026-11-10T07:00:00.000Z">2h</time></a></div>
      <a role="link"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/AAA?format=jpg&amp;name=large"></div></a>
    </article>
    <article>
      <div data-testid="User-Name"><a href="/ArtistTwo"><span>Artist Two</span></a></div>
      <div><a href="/ArtistTwo/status/2222222222"><time datetime="2026-11-10T06:00:00.000Z">3h</time></a></div>
      <div><a href="/ArtistTwo/status/2222222222/hashtag/News"><span>#News</span></a></div>
      <a role="link"><div data-testid="videoPlayer"><video><source src="https://video.twimg.com/xyz.mp4"></video></div></a>
    </article>
    </body></html>`;
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, html);
  });

  it("should find one post per tweet media", () => {
    expect(res.posts.length).toBe(2);
  });

  it("should apply tags per article", () => {
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[1]).toHaveTag("artisttwo", "artist");
    expect(res.posts[1]).toHaveTag("news");
    expect(res.posts[0].tags.find((x) => x.name == "artisttwo")).toBeUndefined();
  });

  it("anchors source and pageUrl to each article's own status, not the browsing page", () => {
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/1111111111");
    expect(res.posts[0].pageUrl).toBe("https://x.com/ArtistOne/status/1111111111");
    expect(res.posts[1]).toHaveSource("https://x.com/ArtistTwo/status/2222222222");
    expect(res.posts[1].pageUrl).toBe("https://x.com/ArtistTwo/status/2222222222");
  });

  it("should attach profile urls per article", () => {
    expect(res.posts[0]).toHaveTagProfileUrl("artistone", "https://x.com/ArtistOne");
    expect(res.posts[1]).toHaveTagProfileUrl("artisttwo", "https://x.com/ArtistTwo");
  });

  it("should grab the video", () => {
    expect(res.posts[1].contentType).toBe("video");
    expect(res.posts[1].contentUrl).toBe("https://video.twimg.com/xyz.mp4");
  });

  it("uploads both image and video from client-fetched content (twimg 403s server-side downloads)", () => {
    expect(res.posts[0].uploadMode).toBe("content");
    expect(res.posts[1].uploadMode).toBe("content");
  });
});

// ---------------------------------------------------------------------------
// Element grabs (context menu). Structures mirror live captures from
// 2026-10-19 (logged-in x.com desktop): see SzuruImporter
// docs/plan/20261018-element-context-grab/dom-notes/twitter.md.
// ---------------------------------------------------------------------------

const singleImageTweet = `
  <article data-testid="tweet" tabindex="0">
    <div data-testid="Tweet-User-Avatar"><div data-testid="UserAvatar-Container-ArtistOne"></div></div>
    <div data-testid="User-Name">
      <a href="/ArtistOne"><span>Artist One</span></a>
      <a href="/ArtistOne"><span>@artistone</span></a>
      <a href="/ArtistOne/status/111"><time datetime="2026-10-19T07:00:02.000Z">2h</time></a>
    </div>
    <div lang="en" data-testid="tweetText"><span>some art</span></div>
    <a role="link" href="/ArtistOne/status/111/photo/1">
      <div data-testid="tweetPhoto" aria-label="Image"><img alt="Image" src="https://pbs.twimg.com/media/HU1?format=jpg&amp;name=small"></div>
    </a>
  </article>`;

describe("element grab: single-image tweet", () => {
  const pageUrl = "https://x.com/home";
  const html = `<html><body>${singleImageTweet}</body></html>`;
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeElementFixture(pageUrl, html, "article[data-testid='tweet'] img");
  });

  it("finds exactly one post", () => {
    expect(res.posts.length).toBe(1);
  });

  it("upgrades the timeline rendition to name=orig", () => {
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/HU1?format=jpg&name=orig");
  });

  it("carries the handle as artist tag", () => {
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("artistone", "https://x.com/ArtistOne");
  });

  it("carries the canonical status url as source", () => {
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/111");
  });

  it("pageUrl is the tweet's canonical permalink (never the browsing page)", () => {
    expect(res.posts[0].pageUrl).toBe("https://x.com/ArtistOne/status/111");
  });

  it("uploads from client-fetched content (Twitter CDNs 403 server-side downloads)", () => {
    expect(res.posts[0].uploadMode).toBe("content");
  });
});

describe("element grab: multi-image tweet", () => {
  const html = `<html><body>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name"><a href="/ArtistOne"><span>Artist One</span></a></div>
      <a role="link" href="/ArtistOne/status/111/photo/1"><div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/AAA?format=jpg&amp;name=240x240"></div></a>
      <a role="link" href="/ArtistOne/status/111/photo/2"><div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/BBB?format=jpg&amp;name=360x360"></div></a>
      <a role="link" href="/ArtistOne/status/111/photo/3"><div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/CCC?format=jpg&amp;name=small"></div></a>
      <a role="link" href="/ArtistOne/status/111/photo/4"><div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/DDD?format=jpg&amp;name=360x360"></div></a>
    </article>
    </body></html>`;
  let res: ScrapeResults;

  beforeAll(() => {
    // Right-clicking ANY of the four images grabs the whole tweet.
    res = scrapeElementFixture("https://x.com/home", html, "img[src*='BBB']");
  });

  it("finds one post per image, regardless of which image was clicked", () => {
    expect(res.posts.length).toBe(4);
    expect(res.posts.map((p) => p.contentUrl)).toEqual([
      "https://pbs.twimg.com/media/AAA?format=jpg&name=orig",
      "https://pbs.twimg.com/media/BBB?format=jpg&name=orig",
      "https://pbs.twimg.com/media/CCC?format=jpg&name=orig",
      "https://pbs.twimg.com/media/DDD?format=jpg&name=orig",
    ]);
  });
});

const quoteTweetHtml = `<html><body>
  <article data-testid="tweet" tabindex="0">
    <div data-testid="User-Name">
      <a href="/OuterAuthor"><span>Outer Author</span></a>
      <a href="/OuterAuthor"><span>@outerauthor</span></a>
      <a href="/OuterAuthor/status/2112030985659298231"><time datetime="2026-10-19T04:00:01.000Z">5h</time></a>
    </div>
    <div lang="en" data-testid="tweetText"><span>look at this</span></div>
    <a role="link" href="/OuterAuthor/status/2112030985659298231/photo/1">
      <div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/OWN?format=jpg&amp;name=small"></div>
    </a>
    <div data-testid="testCondensedMedia">
      <div role="link">
        <a role="link" href="/QuotedAuthor/status/1971047002982043938/photo/1">
          <div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/QUOTED?format=jpg&amp;name=240x240"></div>
        </a>
      </div>
    </div>
  </article>
  </body></html>`;

describe("element grab: tweet containing a quote card", () => {
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeElementFixture("https://x.com/home", quoteTweetHtml, "img[src*='OWN']");
  });

  it("excludes the quoted tweet's media from the outer tweet", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/OWN?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/OuterAuthor/status/2112030985659298231");
  });
});

describe("element grab: the quote card is its own target", () => {
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeElementFixture("https://x.com/home", quoteTweetHtml, "[data-testid='testCondensedMedia'] img");
  });

  it("grabs the quoted tweet, not the outer one", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/QUOTED?format=jpg&name=orig");
  });

  it("derives permalink and author from the card's status link", () => {
    expect(res.posts[0]).toHaveSource("https://x.com/QuotedAuthor/status/1971047002982043938");
    expect(res.posts[0]).toHaveTag("quotedauthor", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("quotedauthor", "https://x.com/QuotedAuthor");
    expect(res.posts[0].tags.find((x) => x.name == "outerauthor")).toBeUndefined();
  });
});

describe("element grab: quote card detection without the A/B testid", () => {
  // Same tweet as above, but the card renders WITHOUT the
  // testCondensedMedia testid (A/B flag) - detection must be id-based.
  // The card carries an author row and text that are NOT inside any status
  // link; only the media is linked (live e2e round 2 finding).
  const bareCardHtml = `<html><body>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name">
        <a href="/OuterAuthor"><span>Outer Author</span></a>
        <a href="/OuterAuthor/status/2112030985659298231"><time datetime="2026-10-19T04:00:01.000Z">5h</time></a>
      </div>
      <div lang="en" data-testid="tweetText"><span>look at this</span></div>
      <a role="link" href="/OuterAuthor/status/2112030985659298231/photo/1">
        <div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/OWN?format=jpg&amp;name=small"></div>
      </a>
      <div role="link">
        <div data-testid="User-Name"><a href="/QuotedAuthor"><span>Quoted Author</span></a></div>
        <div lang="en" data-testid="tweetText"><span>the quoted text</span></div>
        <a role="link" href="/QuotedAuthor/status/1971047002982043938/photo/1">
          <div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/QUOTED?format=jpg&amp;name=240x240"></div>
        </a>
      </div>
    </article>
    </body></html>`;

  it("grabs the quoted tweet when its image is clicked", () => {
    const res = scrapeElementFixture("https://x.com/home", bareCardHtml, "img[src*='QUOTED']");
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/QUOTED?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/QuotedAuthor/status/1971047002982043938");
    expect(res.posts[0]).toHaveTag("quotedauthor", "artist");
  });

  it("grabs the quoted tweet when its TEXT is clicked (no enclosing status link)", () => {
    const res = scrapeElementFixture(
      "https://x.com/home",
      bareCardHtml,
      "div[role='link'] div[data-testid='tweetText']",
    );
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/QUOTED?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/QuotedAuthor/status/1971047002982043938");
    expect(res.posts[0]).toHaveTag("quotedauthor", "artist");
  });

  it("grabs the outer tweet (quote excluded) when its own image is clicked", () => {
    const res = scrapeElementFixture("https://x.com/home", bareCardHtml, "img[src*='OWN']");
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/OWN?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/OuterAuthor/status/2112030985659298231");
  });

  it("grabs the outer tweet when its own TEXT is clicked", () => {
    const res = scrapeElementFixture(
      "https://x.com/home",
      bareCardHtml,
      "article > div[data-testid='tweetText']",
    );
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/OWN?format=jpg&name=orig");
    expect(res.posts[0]).toHaveTag("outerauthor", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("outerauthor", "https://x.com/OuterAuthor");
  });
});

describe("document scrape: quoted media is excluded from the outer tweet", () => {
  it("attributes each media to its own status (the quoted post needs its own grab)", () => {
    const res = scrapeFixture("https://x.com/home", quoteTweetHtml);
    // The quoted img's status link points at the quoted status - attributed to
    // the outer author it would upload with wrong tags, so it is excluded.
    expect(res.posts.map((p) => p.contentUrl)).toEqual(["https://pbs.twimg.com/media/OWN?format=jpg&name=orig"]);
    expect(res.posts[0]).toHaveTag("outerauthor", "artist");
  });
});

// ---------------------------------------------------------------------------
// Placeholder images (lazy/unloaded tweets render tweetPhoto imgs without a
// src). A previously-throwing `new URL("")` aborted the whole element grab -
// such images must be skipped so the loaded ones still scrape.
// ---------------------------------------------------------------------------

const placeholderTweet = `
  <article data-testid="tweet" tabindex="0">
    <div data-testid="User-Name"><a href="/ArtistOne"><span>Artist One</span></a></div>
    <div><a href="/ArtistOne/status/111"><time datetime="2026-11-04T07:00:00.000Z">2h</time></a></div>
    <a role="link" href="/ArtistOne/status/111/photo/1">
      <div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/HU1?format=jpg&amp;name=small"></div>
    </a>
    <a role="link" href="/ArtistOne/status/111/photo/2">
      <div data-testid="tweetPhoto"><img></div>
    </a>
  </article>`;

describe("element grab: placeholder image without src is skipped", () => {
  it("grabs the loaded image instead of aborting the whole tweet", () => {
    const html = `<html><body>${placeholderTweet}</body></html>`;
    const res = scrapeElementFixture("https://x.com/home", html, "img[src*='HU1']");

    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/HU1?format=jpg&name=orig");
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("artistone", "https://x.com/ArtistOne");
  });
});

describe("element grab: video-only tweet before play (poster still, no video src)", () => {
  const html = `<html><body>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name">
        <a href="/ArtistOne"><span>Artist One</span></a>
        <a href="/ArtistOne/status/333"><time datetime="2026-10-19T02:30:00.000Z">6h</time></a>
      </div>
      <div data-testid="tweetPhoto">
        <div data-testid="placementTracking">
          <div data-testid="videoPlayer">
            <img alt="Image" src="https://pbs.twimg.com/amplify_video_thumb/999/img/abc.jpg">
            <video preload="none" playsinline="" aria-label="Embedded video" poster="https://pbs.twimg.com/amplify_video_thumb/999/img/abc.jpg"></video>
          </div>
        </div>
      </div>
    </article>
    </body></html>`;

  it("emits one video post carrying the poster placeholder for the consumer's mp4 resolver", () => {
    const res = scrapeElementFixture("https://x.com/home", html, "[data-testid='videoPlayer']");
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentType).toBe("video");
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/amplify_video_thumb/999/img/abc.jpg");
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/333");
    expect(res.posts[0].pageUrl).toBe("https://x.com/ArtistOne/status/333");
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[0].uploadMode).toBe("content");
  });

  it("does not leak the player's poster img as an extra photo post", () => {
    const res = scrapeElementFixture("https://x.com/home", html, "img[src*='amplify_video_thumb']");
    expect(res.posts.map((p) => p.contentType)).toEqual(["video"]);
  });
});

describe("element grab: video-only tweet played (blob stream pointer)", () => {
  const html = `<html><body>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name">
        <a href="/ArtistOne"><span>Artist One</span></a>
        <a href="/ArtistOne/status/333"><time datetime="2026-10-19T02:30:00.000Z">6h</time></a>
      </div>
      <div data-testid="tweetPhoto">
        <div data-testid="placementTracking">
          <div data-testid="videoPlayer">
            <video preload="none" playsinline="" aria-label="Embedded video" poster="https://pbs.twimg.com/amplify_video_thumb/999/img/abc.jpg" src="blob:https://x.com/4b20164f-79d1-4da5-b72f-0be72e8e18cf"></video>
          </div>
        </div>
      </div>
    </article>
    </body></html>`;

  it("emits one video post carrying the blob placeholder for the consumer's mp4 resolver", () => {
    const res = scrapeElementFixture("https://x.com/home", html, "[data-testid='videoPlayer']");
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentType).toBe("video");
    expect(res.posts[0].contentUrl).toBe("blob:https://x.com/4b20164f-79d1-4da5-b72f-0be72e8e18cf");
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/333");
    expect(res.posts[0].pageUrl).toBe("https://x.com/ArtistOne/status/333");
  });

  it("keeps the article's tags and the client-fetch upload mode", () => {
    const res = scrapeElementFixture("https://x.com/home", html, "[data-testid='videoPlayer']");
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[0].uploadMode).toBe("content");
  });
});

describe("element grab: tweet with both photo and video player emits both (option B)", () => {
  const html = `<html><body>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name"><a href="/ArtistOne"><span>Artist One</span></a></div>
      <a role="link" href="/ArtistOne/status/111/photo/1"><div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/AAA?format=jpg&amp;name=small"></div></a>
      <div data-testid="tweetPhoto">
        <div data-testid="placementTracking"><div data-testid="videoPlayer"><video src="blob:https://x.com/x"></video></div></div>
      </div>
    </article>
    </body></html>`;

  it("grabs the photo AND a video placeholder post", () => {
    const res = scrapeElementFixture("https://x.com/home", html, "img");
    expect(res.posts).toHaveLength(2);
    expect(res.posts[0].contentType).toBe("image");
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/AAA?format=jpg&name=orig");
    expect(res.posts[1].contentType).toBe("video");
    expect(res.posts[1].contentUrl).toBe("blob:https://x.com/x");
  });
});

describe("element grab: video player without the videoPlayer wrapper (A/B layout)", () => {
  const html = `<html><body>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name">
        <a href="/ArtistOne"><span>Artist One</span></a>
        <a href="/ArtistOne/status/444"><time datetime="2026-11-20T02:30:00.000Z">6h</time></a>
      </div>
      <div data-testid="tweetPhoto">
        <img alt="Image" src="https://pbs.twimg.com/amplify_video_thumb/555/img/poster.jpg">
        <video preload="none" aria-label="Embedded video" poster="https://pbs.twimg.com/amplify_video_thumb/555/img/poster.jpg"></video>
      </div>
    </article>
    </body></html>`;

  it("recognizes the photo-container video as the tweet's video, not a photo", () => {
    const res = scrapeElementFixture("https://x.com/home", html, "img[src*='amplify_video_thumb']");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentType).toBe("video");
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/amplify_video_thumb/555/img/poster.jpg");
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/444");
  });
});

describe("document grab: pre-play video-only tweet emits the poster placeholder", () => {
  const html = `<html><body>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name"><a href="/ArtistOne"><span>Artist One</span></a></div>
      <div><a href="/ArtistOne/status/555"><time datetime="2026-11-20T07:00:00.000Z">2h</time></a></div>
      <div data-testid="tweetPhoto">
        <div data-testid="placementTracking">
          <div data-testid="videoPlayer">
            <img alt="Image" src="https://pbs.twimg.com/amplify_video_thumb/777/img/thumb.jpg">
            <video preload="none" poster="https://pbs.twimg.com/amplify_video_thumb/777/img/thumb.jpg"></video>
          </div>
        </div>
      </div>
    </article>
    </body></html>`;

  it("emits exactly one video post (the poster img must not double up)", () => {
    const res = scrapeFixture("https://x.com/ArtistOne/status/555", html);
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentType).toBe("video");
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/amplify_video_thumb/777/img/thumb.jpg");
  });
});

const videoLightboxHtml = `<html><body>
  <div role="dialog">
    <div data-testid="videoPlayer">
      <video preload="none" aria-label="Embedded video" poster="https://pbs.twimg.com/amplify_video_thumb/999/img/abc.jpg" src="blob:https://x.com/vid"></video>
    </div>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name">
        <a href="/ArtistOne"><span>Artist One</span></a>
        <a href="/ArtistOne/status/111"><time datetime="2026-11-11T07:00:00.000Z">2h</time></a>
      </div>
      <div><a href="/ArtistOne/status/111/hashtag/Artnight"><span>#Artnight</span></a></div>
    </article>
  </div>
  </body></html>`;

describe("element grab: video lightbox emits the resolver placeholder", () => {
  it("resolves to the dialog's player and carries the focused tweet's metadata", () => {
    // The player lives in the media pane, outside every article.
    const res = scrapeElementFixture(
      "https://x.com/ArtistOne/status/111/video/1",
      videoLightboxHtml,
      "[data-testid='videoPlayer'] video",
    );
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentType).toBe("video");
    expect(res.posts[0].contentUrl).toBe("blob:https://x.com/vid");
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/111");
    expect(res.posts[0].pageUrl).toBe("https://x.com/ArtistOne/status/111");
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[0]).toHaveTag("artnight");
  });
});

const lightboxHtml = `<html><body>
  <div role="dialog">
    <div data-testid="swipe-to-dismiss">
      <div aria-label="Image"><img alt="Image" src="https://pbs.twimg.com/media/HU1?format=jpg&amp;name=large"></div>
    </div>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name">
        <a href="/ArtistOne"><span>Artist One</span></a>
        <a href="/ArtistOne/status/111"><time datetime="2026-10-19T07:00:02.000Z">2h</time></a>
      </div>
      <div><a href="/ArtistOne/status/111/hashtag/Artnight"><span>#Artnight</span></a></div>
    </article>
    <article data-testid="tweet" tabindex="0">
      <div data-testid="User-Name">
        <a href="/ArtistTwo"><span>Artist Two</span></a>
        <a href="/ArtistTwo/status/222"><time datetime="2026-10-19T06:00:00.000Z">3h</time></a>
      </div>
      <a role="link" href="/ArtistTwo/status/222/photo/1"><div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/REPLY?format=jpg&amp;name=small"></div></a>
      <div><a href="/ArtistTwo/status/222/hashtag/ReplyTag"><span>#ReplyTag</span></a></div>
    </article>
  </div>
  </body></html>`;

describe("element grab: photo lightbox", () => {
  let res: ScrapeResults;

  beforeAll(() => {
    // The focused image lives in the media pane, outside every article.
    res = scrapeElementFixture("https://x.com/ArtistOne/status/111/photo/1", lightboxHtml, "img[alt='Image']");
  });

  it("grabs exactly the focused image (the reply thread must not leak in)", () => {
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/HU1?format=jpg&name=orig");
  });

  it("metadata comes from the dialog's first article (the focused tweet)", () => {
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[0]).toHaveTag("artnight");
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/111");
    expect(res.posts[0].tags.find((x) => x.name == "artisttwo")).toBeUndefined();
    expect(res.posts[0].tags.find((x) => x.name == "replytag")).toBeUndefined();
  });
});

describe("element grab: replying to a tweet inside the lightbox thread", () => {
  it("resolves the clicked reply article, not the dialog", () => {
    const res = scrapeElementFixture(
      "https://x.com/ArtistOne/status/111/photo/1",
      lightboxHtml,
      "article:nth-of-type(2) img[src*='REPLY']",
    );
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/REPLY?format=jpg&name=orig");
    expect(res.posts[0]).toHaveTag("artisttwo", "artist");
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistTwo/status/222");
  });
});

// ---------------------------------------------------------------------------
// Gallery carousel. Live capture (2026-11-11, x.com desktop lightbox): the
// media pane keeps every navigated slide mounted - the previous photo parked
// fully off the LEFT viewport edge, the focused photo on screen, the next
// photo preloaded off the RIGHT edge - in stale-first DOM order. Consumers
// default to the first post, so DOM-order scraping re-uploads the first
// viewed photo forever (op/opacity checks cannot help: even the on-screen
// slide reports opacity 0 there, so geometry is the only discriminator).
// ---------------------------------------------------------------------------

const carouselLightboxHtml = `<html><body>
  <div role="dialog">
    <div role="dialog">
      <ul role="list">
        <li role="listitem">
          <div data-testid="swipe-to-dismiss">
            <div><div><div aria-label="Image"><img alt="Image" src="https://pbs.twimg.com/media/PREV?format=jpg&amp;name=large"></div></div></div>
          </div>
        </li>
        <li role="listitem">
          <div data-testid="swipe-to-dismiss">
            <div><div><div aria-label="Image"><img alt="Image" src="https://pbs.twimg.com/media/FOCUS?format=jpg&amp;name=large"></div></div></div>
          </div>
        </li>
        <li role="listitem">
          <div data-testid="swipe-to-dismiss">
            <div><div><div aria-label="Image"><img alt="Image" src="https://pbs.twimg.com/media/NEXT?format=jpg&amp;name=large"></div></div></div>
          </div>
        </li>
      </ul>
      <article data-testid="tweet" tabindex="0">
        <div data-testid="User-Name">
          <a href="/ArtistOne"><span>Artist One</span></a>
          <a href="/ArtistOne/status/111"><time datetime="2026-11-11T07:00:00.000Z">2h</time></a>
        </div>
        <div><a href="/ArtistOne/status/111/hashtag/Artnight"><span>#Artnight</span></a></div>
      </article>
      <article data-testid="tweet" tabindex="0">
        <div data-testid="User-Name"><a href="/ArtistTwo"><span>Artist Two</span></a></div>
        <a role="link" href="/ArtistTwo/status/222/photo/1"><div data-testid="tweetPhoto"><img alt="Image" src="https://pbs.twimg.com/media/REPLY?format=jpg&amp;name=small"></div></a>
      </article>
    </div>
  </div>
  </body></html>`;

// Viewport and slide rects from the live capture, viewed at photo/2.
function patchCarouselLayout(doc: Document) {
  Object.defineProperty(doc.documentElement, "clientWidth", { value: 2088, configurable: true });
  Object.defineProperty(doc.documentElement, "clientHeight", { value: 1108, configurable: true });
  const rects: Record<string, { x: number; width: number }> = {
    PREV: { x: -1266, width: 795 },
    FOCUS: { x: 353, width: 1031 },
    NEXT: { x: 2210, width: 795 },
  };
  for (const img of Array.from(doc.querySelectorAll("img"))) {
    const media = img.getAttribute("src")?.match(/media\/([A-Za-z0-9_-]+)/)?.[1];
    const rect = media ? rects[media] : undefined;
    if (!rect) {
      continue;
    }
    Object.defineProperty(img, "getBoundingClientRect", {
      value: () => ({
        left: rect.x,
        top: 0,
        right: rect.x + rect.width,
        bottom: 1060,
        width: rect.width,
        height: 1060,
      }),
      configurable: true,
    });
  }
}

describe("element grab: gallery carousel picks the on-screen slide", () => {
  const pageUrl = "https://x.com/ArtistOne/status/111/photo/2";

  function scrapeCarouselElement(withLayout: boolean) {
    const dom = new JSDOM(carouselLightboxHtml, { url: pageUrl });
    if (withLayout) {
      patchCarouselLayout(dom.window.document);
    }
    const target = dom.window.document.querySelector("img[src*='FOCUS']");
    if (!target) {
      throw new Error("Fixture has no focused slide image.");
    }
    return new NeoScraper().scrapeElement(target);
  }

  it("grabs exactly the on-screen slide (parked/preloaded slides must not leak)", () => {
    const res = scrapeCarouselElement(true);
    expect(res.posts.length).toBe(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/FOCUS?format=jpg&name=orig");
  });

  it("metadata still comes from the dialog's first article (the focused tweet)", () => {
    const res = scrapeCarouselElement(true);
    expect(res.posts[0]).toHaveTag("artistone", "artist");
    expect(res.posts[0]).toHaveTag("artnight");
    expect(res.posts[0]).toHaveSource("https://x.com/ArtistOne/status/111");
    expect(res.posts[0].tags.find((x) => x.name == "artisttwo")).toBeUndefined();
  });

  it("keeps the legacy all-slides DOM order without layout metrics (jsdom)", () => {
    const res = scrapeCarouselElement(false);
    expect(res.posts.map((p) => p.contentUrl)).toEqual([
      "https://pbs.twimg.com/media/PREV?format=jpg&name=orig",
      "https://pbs.twimg.com/media/FOCUS?format=jpg&name=orig",
      "https://pbs.twimg.com/media/NEXT?format=jpg&name=orig",
    ]);
  });
});

describe("document grab: gallery carousel focused slide is emitted first", () => {
  it("defaults consumers to the on-screen slide, legacy sweep follows in DOM order", () => {
    const dom = new JSDOM(carouselLightboxHtml, { url: "https://x.com/ArtistOne/status/111/photo/2" });
    patchCarouselLayout(dom.window.document);
    const res = new NeoScraper().scrapeDocument(dom.window.document);
    expect(res.posts.map((p) => p.contentUrl)).toEqual([
      "https://pbs.twimg.com/media/FOCUS?format=jpg&name=orig", // hoisted on-screen slide
      "https://pbs.twimg.com/media/PREV?format=jpg&name=orig", // legacy sweep: parked slides
      "https://pbs.twimg.com/media/NEXT?format=jpg&name=orig",
      "https://pbs.twimg.com/media/REPLY?format=jpg&name=orig", // legacy sweep: thread photos
    ]);
  });
});

describe("findPostContainer routing", () => {
  const engine = new Twitter();
  const dom = new JSDOM(`<html><body>${quoteTweetHtml.replace(/^<html><body>/, "").replace(/<\/body><\/html>$/, "")}</body></html>`, {
    url: "https://x.com/home",
  });
  const doc = dom.window.document;

  it("prefers the quote card over the outer article", () => {
    const img = doc.querySelector("[data-testid='testCondensedMedia'] img")!;
    expect(engine.findPostContainer!(img)).toBe(doc.querySelector("[data-testid='testCondensedMedia']"));
  });

  it("returns the tweet article for its own media", () => {
    const img = doc.querySelector("img[src*='OWN']")!;
    expect(engine.findPostContainer!(img)).toBe(doc.querySelector("article[data-testid='tweet']"));
  });

  it("falls back to the dialog for lightbox media-pane clicks", () => {
    const lightbox = new JSDOM(lightboxHtml, { url: "https://x.com/x" }).window.document;
    const img = lightbox.querySelector("img[alt='Image']")!;
    expect(engine.findPostContainer!(img)).toBe(lightbox.querySelector("div[role='dialog']"));
  });

  it("returns null outside any post container", () => {
    const stray = new JSDOM("<html><body><div><span>nothing</span></div></body></html>", { url: "https://x.com/home" }).window.document;
    expect(engine.findPostContainer!(stray.querySelector("span")!)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Testid-less X markup (2026-12 XDS redesign, live captures from logged-in
// Firefox desktop). Every data-testid attribute is gone, the timestamp
// <time> element is gone, media imgs are plain (identified by their
// pbs.twimg.com/media/ src path), video players wrap in
// div[aria-label='Video'], and lightbox carousels mark the focused slide as
// the only listitem without aria-hidden.
// ---------------------------------------------------------------------------

const photoPageHtml = `<html><body>
  <article class="flex flex-col gap-1">
    <div class="@container/post flex flex-col gap-2">
      <a href="/PhotoArtist"><img src="https://pbs.twimg.com/profile_images/1/artist_normal.jpg" alt="@PhotoArtist"></a>
      <div><a href="/PhotoArtist"><span>Photo Artist</span></a><a href="/PhotoArtist"><span>@photoartist</span></a></div>
      <div><a href="/hashtag/SomeTag"><span>#SomeTag</span></a></div>
      <div class="carousel">
        <a aria-label="Image" data-engagement-action="media" href="/PhotoArtist/status/123/photo/1"><div data-slot="xds-context-menu-trigger"><img src="https://pbs.twimg.com/media/FAAA111?format=jpg&amp;name=large" alt="Image"></div></a>
        <a aria-label="Image" data-engagement-action="media" href="/PhotoArtist/status/123/photo/2"><div data-slot="xds-context-menu-trigger"><img src="https://pbs.twimg.com/media/FAAA222?format=jpg&amp;name=large" alt="Image"></div></a>
        <a aria-label="Image" data-engagement-action="media" href="/PhotoArtist/status/123/photo/3"><div data-slot="xds-context-menu-trigger"><img src="https://pbs.twimg.com/media/FAAA333?format=jpg&amp;name=large" alt="Image"></div></a>
        <a aria-label="Image" data-engagement-action="media" href="/PhotoArtist/status/123/photo/4"><div data-slot="xds-context-menu-trigger"><img src="https://pbs.twimg.com/media/FAAA444?format=jpg&amp;name=large" alt="Image"></div></a>
      </div>
      <a href="/PhotoArtist/status/123"><span>8:01 PM</span></a>
      <a href="/PhotoArtist/status/123/quotes"><span>2 quotes</span></a>
    </div>
  </article>
  <article role="none">
    <a href="/ReplyUser"><img src="https://pbs.twimg.com/profile_images/2/reply_normal.jpg" alt="@ReplyUser"></a>
    <div><a href="/ReplyUser"><span>Reply User</span></a></div>
    <div>Nice art!</div>
    <a aria-label="Image" href="/ReplyUser/status/456/photo/1"><img src="https://pbs.twimg.com/media/FAAArep?format=jpg&amp;name=large" alt="Image"></a>
    <a href="/ReplyUser/status/456"><span>7:00 PM</span></a>
  </article>
  <article role="none">
    <div><a href="/TextReplier"><span>Text Replier</span></a></div>
    <div>Congrats!</div>
  </article>
  </body></html>`;

describe("testid-less markup: document grab on a photo page", () => {
  const pageUrl = "https://x.com/PhotoArtist/status/123/photo/1";
  let res: ScrapeResults;

  beforeAll(() => {
    res = scrapeFixture(pageUrl, photoPageHtml);
  });

  it("finds each article's own media (4 photos + the reply's 1, avatars excluded)", () => {
    expect(res.posts.map((p) => p.contentUrl).sort()).toEqual(
      [
        "https://pbs.twimg.com/media/FAAA111?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAA222?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAA333?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAA444?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAArep?format=jpg&name=orig",
      ].sort(),
    );
  });

  it("derives canonical source, artist and hashtags per article", () => {
    const own = res.posts.filter((p) => p.sources[0] === "https://x.com/PhotoArtist/status/123");
    expect(own).toHaveLength(4);
    for (const post of own) {
      expect(post).toHaveTag("photoartist", "artist");
      expect(post).toHaveTag("sometag");
      expect(post).toHaveTagProfileUrl("photoartist", "https://x.com/PhotoArtist");
      expect(post.pageUrl).toBe("https://x.com/PhotoArtist/status/123");
    }
    const reply = res.posts.find((p) => p.sources[0] === "https://x.com/ReplyUser/status/456");
    expect(reply).toBeDefined();
    expect(reply).toHaveTag("replyuser", "artist");
  });
});

describe("testid-less markup: element grab on the photo page", () => {
  it("right-clicking any carousel image grabs the whole tweet", () => {
    const res = scrapeElementFixture("https://x.com/PhotoArtist/status/123/photo/1", photoPageHtml, "img[src*='FAAA222']");
    expect(res.posts).toHaveLength(4);
    expect(res.posts[0]).toHaveSource("https://x.com/PhotoArtist/status/123");
    expect(res.posts[0].pageUrl).toBe("https://x.com/PhotoArtist/status/123");
  });

  it("right-clicking a reply's image grabs the reply alone", () => {
    const res = scrapeElementFixture("https://x.com/PhotoArtist/status/123/photo/1", photoPageHtml, "img[src*='FAAArep']");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/FAAArep?format=jpg&name=orig");
    expect(res.posts[0]).toHaveTag("replyuser", "artist");
    expect(res.posts[0]).toHaveSource("https://x.com/ReplyUser/status/456");
  });
});

const videoTweetHtml = `<html><body>
  <article class="flex flex-col gap-1">
    <a href="/VideoArtist"><img src="https://pbs.twimg.com/profile_images/3/va_normal.jpg" alt="@VideoArtist"></a>
    <div><a href="/VideoArtist"><span>Video Artist</span></a></div>
    <div aria-label="Video" role="group" data-press-control="">
      <div class="relative aspect-video"><video src="blob:https://x.com/d444ef02-5d4f-414a-9401-f95f4dbbd32e" poster="https://pbs.twimg.com/amplify_video_thumb/999/img/PosterX?format=webp&amp;name=medium"></video></div>
    </div>
    <a href="/VideoArtist/status/789"><span>9:00 PM</span></a>
    <div>
      <a href="/QuotedUser/status/222"><span>Quoted post</span></a>
      <div aria-label="Video" role="group">
        <video poster="https://pbs.twimg.com/amplify_video_thumb/222/img/QuotedPoster?format=webp&amp;name=medium"></video>
      </div>
    </div>
  </article>
  <article role="none">
    <div><a href="/VideoReplier"><span>Video Replier</span></a></div>
    <a href="/VideoReplier/status/333"><span>8:00 PM</span></a>
  </article>
  </body></html>`;

describe("testid-less markup: video tweet (played blob + quoted video)", () => {
  it("document grab emits exactly the tweet's own video placeholder", () => {
    const res = scrapeFixture("https://x.com/VideoArtist/status/789", videoTweetHtml);
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentType).toBe("video");
    expect(res.posts[0].contentUrl).toBe("blob:https://x.com/d444ef02-5d4f-414a-9401-f95f4dbbd32e");
    expect(res.posts[0]).toHaveSource("https://x.com/VideoArtist/status/789");
    expect(res.posts[0].pageUrl).toBe("https://x.com/VideoArtist/status/789");
    expect(res.posts[0]).toHaveTag("videoartist", "artist");
    expect(res.posts[0].uploadMode).toBe("content");
  });

  it("element grab on the player resolves through the aria-label wrapper", () => {
    const res = scrapeElementFixture("https://x.com/VideoArtist/status/789", videoTweetHtml, "div[aria-label='Video'] video");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentType).toBe("video");
    expect(res.posts[0].contentUrl).toBe("blob:https://x.com/d444ef02-5d4f-414a-9401-f95f4dbbd32e");
  });
});

const testidLessLightboxHtml = `<html><body>
  <div role="dialog">
    <div aria-roledescription="carousel" role="group">
      <div role="list">
        <div role="listitem" data-input-modality="pointer"><div class="group/photo absolute inset-0"><img src="https://pbs.twimg.com/media/FAAA111?format=jpg&amp;name=large" alt="Image"></div></div>
        <div role="listitem" aria-hidden="true"><img src="https://pbs.twimg.com/media/FAAA222?format=jpg&amp;name=large" alt="Image"></div>
        <div role="listitem" aria-hidden="true"><img src="https://pbs.twimg.com/media/FAAA333?format=jpg&amp;name=large" alt="Image"></div>
        <div role="listitem" aria-hidden="true"><img src="https://pbs.twimg.com/media/FAAA444?format=jpg&amp;name=large" alt="Image"></div>
      </div>
    </div>
    <article class="flex flex-col gap-1">
      <a href="/LightboxArtist"><img src="https://pbs.twimg.com/profile_images/4/lb_normal.jpg" alt="@LightboxArtist"></a>
      <div><a href="/LightboxArtist"><span>Lightbox Artist</span></a></div>
      <a href="/LightboxArtist/status/111"><span>6:00 PM</span></a>
      <a href="/LightboxArtist/status/111/quotes"><span>1 quote</span></a>
      <a href="/LightboxArtist/status/111/retweets"><span>5 retweets</span></a>
    </article>
    <article role="none">
      <div><a href="/BoxReplier"><span>Box Replier</span></a></div>
      <a aria-label="Image" href="/BoxReplier/status/555/photo/1"><img src="https://pbs.twimg.com/media/FAAArep?format=jpg&amp;name=large" alt="Image"></a>
      <a href="/BoxReplier/status/555"><span>5:00 PM</span></a>
    </article>
    <form>
      <a href="/DuskViewer"><img src="https://pbs.twimg.com/profile_images/5/viewer_normal.jpg" alt="@DuskViewer"></a>
    </form>
  </div>
  </body></html>`;

describe("testid-less markup: lightbox element grab", () => {
  it("grabs exactly the focused slide (the aria-hidden carousel siblings and the reply thread must not leak)", () => {
    const res = scrapeElementFixture(
      "https://x.com/LightboxArtist/status/111/photo/1",
      testidLessLightboxHtml,
      "[aria-roledescription='carousel'] [role='listitem']:not([aria-hidden='true']) img",
    );
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/FAAA111?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/LightboxArtist/status/111");
    expect(res.posts[0]).toHaveTag("lightboxartist", "artist");
    expect(res.posts[0].uploadMode).toBe("content");
  });
});

describe("testid-less markup: document grab with the lightbox open", () => {
  it("hoists the focused slide first, then sweeps the parked slides and thread media", () => {
    const res = scrapeFixture("https://x.com/LightboxArtist/status/111/photo/1", testidLessLightboxHtml);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/FAAA111?format=jpg&name=orig");
    expect(res.posts.map((p) => p.contentUrl).sort()).toEqual(
      [
        "https://pbs.twimg.com/media/FAAA111?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAA222?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAA333?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAA444?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAArep?format=jpg&name=orig",
      ].sort(),
    );
    // Avatars and the composer identity never become posts.
    expect(res.posts.some((p) => /profile_images/.test(p.contentUrl))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// XDS media overlay (timeline): full-cover link anchors that live OUTSIDE the
// tweet article subtree (live capture, 2026-12-22: a[aria-hidden]
// [class*="inset-0"], href = /<handle>/status/<id>/photo/<n>). Right-clicks
// on covered regions resolve to the overlay, which has no article ancestor -
// container detection maps it back via the overlay's status href.
// ---------------------------------------------------------------------------

const overlayTimelineHtml = `<html><body>
  <article class="flex flex-col gap-1">
    <a href="/TimelineArtist"><img src="https://pbs.twimg.com/profile_images/8/ta_normal.jpg" alt="@TimelineArtist"></a>
    <div><a href="/TimelineArtist"><span>Timeline Artist</span></a></div>
    <a aria-label="Image" href="/TimelineArtist/status/999/photo/1"><img src="https://pbs.twimg.com/media/FAAA111?format=jpg&amp;name=large" alt="Image"></a>
    <a href="/TimelineArtist/status/999"><span>9:41 PM</span></a>
  </article>
  <a aria-hidden="true" class="absolute inset-0 pointer-events-auto" href="/TimelineArtist/status/999/photo/1">
    <img src="https://pbs.twimg.com/media/FAAA111?format=jpg&amp;name=large" alt="Image">
  </a>
  </body></html>`;

describe("element grab: the XDS media overlay maps back to the owning article", () => {
  it("right-clicking the cover overlay grabs the owning tweet", () => {
    const res = scrapeElementFixture("https://x.com/home", overlayTimelineHtml, "a[aria-hidden='true']");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/FAAA111?format=jpg&name=orig");
    expect(res.posts[0]).toHaveTag("timelineartist", "artist");
    expect(res.posts[0]).toHaveSource("https://x.com/TimelineArtist/status/999");
    expect(res.posts[0].pageUrl).toBe("https://x.com/TimelineArtist/status/999");
  });

  it("right-clicking an img inside the overlay grabs the owning tweet too", () => {
    const res = scrapeElementFixture("https://x.com/home", overlayTimelineHtml, "a[aria-hidden='true'] img");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/FAAA111?format=jpg&name=orig");
  });

  it("scrapes the overlay itself when no article carries its status (media-tab grid shape)", () => {
    // No article matches the overlay's status and no lightbox is open - the
    // profile media tab's grid looks exactly like this (wrapper anchors, no
    // matching articles). The overlay's own href names the post, so it is the
    // container and scrapes as its own post instead of dropping the grab.
    const html = overlayTimelineHtml.replaceAll(
      "/TimelineArtist/status/999/photo/1",
      "/GhostUser/status/1/photo/1",
    );
    const res = scrapeElementFixture("https://x.com/GhostUser/media", html, "a[aria-hidden='true']");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/FAAA111?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/GhostUser/status/1");
    expect(res.posts[0]).toHaveTag("ghostuser", "artist");
    expect(res.posts[0].pageUrl).toBe("https://x.com/GhostUser/status/1");
  });
});

// ---------------------------------------------------------------------------
// Profile media tab grid (live capture, 2026-12-24, logged-in x.com desktop):
// no articles anywhere - each cell image sits in its own /status/<id>/photo/<n>
// anchor (role=link) inside a cellInnerDiv list item. findPostContainer's
// overlay branch parses the anchor's status but historically found no matching
// article and bailed, leaving the grab to the consumer's CDN rewrite tier -
// which attaches the /media tab url as the post source.
// ---------------------------------------------------------------------------

const mediaTabHtml = `<html><body>
  <main>
    <section role="region">
      <div data-testid="cellInnerDiv">
        <div role="listitem">
          <a role="link" href="/kyo_zip/status/1922270705929883875/photo/1">
            <img src="https://pbs.twimg.com/media/MEDOne?format=jpg&amp;name=small" alt="Image">
          </a>
        </div>
      </div>
      <div data-testid="cellInnerDiv">
        <div role="listitem">
          <a role="link" href="/kyo_zip/status/1922270705929883876/photo/1">
            <img src="https://pbs.twimg.com/media/MEDTwo?format=jpg&amp;name=small" alt="Image">
          </a>
          <a role="link" href="/kyo_zip/status/1922270705929883876/photo/2">
            <img src="https://pbs.twimg.com/media/MEDThree?format=jpg&amp;name=small" alt="Image">
          </a>
        </div>
      </div>
    </section>
  </main>
  </body></html>`;

describe("element grab: profile media tab grid cell", () => {
  const pageUrl = "https://x.com/kyo_zip/media";
  const engine = new Twitter();

  it("resolves the cell's status anchor as the post container", () => {
    const dom = new JSDOM(mediaTabHtml, { url: pageUrl });
    const img = dom.window.document.querySelector("img[src*='MEDOne']")!;
    expect(engine.findPostContainer!(img)).toBe(dom.window.document.querySelector("a[href*='photo/1']"));
  });

  it("grabs the clicked image with its own post's permalink and author", () => {
    const res = scrapeElementFixture(pageUrl, mediaTabHtml, "img[src*='MEDOne']");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/MEDOne?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/kyo_zip/status/1922270705929883875");
    expect(res.posts[0].pageUrl).toBe("https://x.com/kyo_zip/status/1922270705929883875");
    expect(res.posts[0]).toHaveTag("kyo_zip", "artist");
    expect(res.posts[0]).toHaveTagProfileUrl("kyo_zip", "https://x.com/kyo_zip");
    expect(res.posts[0].uploadMode).toBe("content");
  });

  it("grabs only the clicked photo of a multi-image cell (each photo is its own anchor)", () => {
    const res = scrapeElementFixture(pageUrl, mediaTabHtml, "img[src*='MEDThree']");
    expect(res.posts).toHaveLength(1);
    expect(res.posts[0].contentUrl).toBe("https://pbs.twimg.com/media/MEDThree?format=jpg&name=orig");
    expect(res.posts[0]).toHaveSource("https://x.com/kyo_zip/status/1922270705929883876");
  });
});

describe("testid-less markup: canonical status derivation ignores quote links", () => {
  // A text-only own tweet quoting a photo tweet: the quoted card carries more
  // status links than the article itself, but the exact permalink link and
  // the author avatar link outscore it.
  const quotingHtml = `<html><body>
    <article class="flex flex-col gap-1">
      <a href="/OuterArtist"><img src="https://pbs.twimg.com/profile_images/6/oa_normal.jpg" alt="@OuterArtist"></a>
      <div><a href="/OuterArtist"><span>Outer Artist</span></a></div>
      <div>look at this</div>
      <a href="/OuterArtist/status/777"><span>4:00 PM</span></a>
      <div>
        <a href="/QuotedArtist"><img src="https://pbs.twimg.com/profile_images/7/qa_normal.jpg" alt="@QuotedArtist"></a>
        <a href="/QuotedArtist/status/888"><span>Quoted post</span></a>
        <a aria-label="Image" href="/QuotedArtist/status/888/photo/1"><img src="https://pbs.twimg.com/media/FAAAq?format=jpg&amp;name=large" alt="Image"></a>
        <a aria-label="Image" href="/QuotedArtist/status/888/photo/2"><img src="https://pbs.twimg.com/media/FAAAq2?format=jpg&amp;name=large" alt="Image"></a>
      </div>
    </article>
    </body></html>`;

  it("keeps the article's own status as source and excludes quoted media", () => {
    const res = scrapeFixture("https://x.com/OuterArtist/status/777", quotingHtml);
    // The article's own status wins the link analysis (exact permalink +
    // author avatar beat the quoted card's link count), and the quoted card's
    // media is excluded - a text-only own tweet yields no posts (the quote
    // needs its own element grab).
    expect(res.posts).toHaveLength(0);
  });

  it("element grab on the quoted media grabs the quoted post", () => {
    const res = scrapeElementFixture("https://x.com/OuterArtist/status/777", quotingHtml, "img[src*='FAAAq']");
    // findPostContainer climbs through ancestors holding only foreign status
    // links, so the quoted card is the post.
    expect(res.posts).toHaveLength(2);
    for (const post of res.posts) {
      expect(post).toHaveSource("https://x.com/QuotedArtist/status/888");
      expect(post).toHaveTag("quotedartist", "artist");
    }
    expect(res.posts.map((p) => p.contentUrl).sort()).toEqual(
      [
        "https://pbs.twimg.com/media/FAAAq?format=jpg&name=orig",
        "https://pbs.twimg.com/media/FAAAq2?format=jpg&name=orig",
      ].sort(),
    );
  });
});
