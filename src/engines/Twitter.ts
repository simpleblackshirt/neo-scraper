import { ScrapeEngineBase, ScrapeResult, ScrapedPost, ScrapedTag, ScrapeEngineFeature } from "../ScrapeEngine.js";

/**
 * Upgrades a pbs.twimg.com media url to its original-quality rendition:
 * https://pbs.twimg.com/media/stuff?format=jpg&name=900x900
 * -> https://pbs.twimg.com/media/stuff?format=jpg&name=orig
 * Urls without a name param get one appended (raw CDN links may omit it;
 * name=orig is always served). Exported for the extension's tier-1 URL
 * rewrite resolvers, which run in the background without a DOM.
 */
export function getOriginalImageUrlFromUrl(url: string) {
  const parsed = new URL(url);
  if (parsed.searchParams.get("name") != "orig") {
    parsed.searchParams.set("name", "orig");
  }
  return parsed.href;
}

/**
 * Media imgs can render without a usable src (lazy placeholders); one of them
 * must not abort the whole grab - such images are skipped (undefined).
 */
export function getOriginalImageUrl(image: HTMLImageElement): URL | undefined {
  if (!image.getAttribute("src")) {
    return undefined;
  }
  try {
    return new URL(getOriginalImageUrlFromUrl(image.src));
  } catch {
    return undefined;
  }
}

/**
 * The artist tag for an author handle, with the profile url attached.
 */
function artistTagFromHandle(handle: string): ScrapedTag {
  return new ScrapedTag(handle, "artist", "https://x.com/" + handle);
}

/**
 * The canonical status behind a status-ish href: /<handle>/status/<id> with
 * every view suffix (photo/<n>, quotes, analytics, retweets, likes) and query
 * stripped. Undefined for anything else.
 */
interface CanonicalStatus {
  handle: string;
  id: string;
  url: string;
}

function canonicalStatusFromHref(href: string | null | undefined): CanonicalStatus | undefined {
  const match = href?.match(/^\/([^/]+)\/status\/(\d+)/);
  if (!match) {
    return undefined;
  }
  return { handle: match[1], id: match[2], url: `https://x.com/${match[1]}/status/${match[2]}` };
}

/**
 * Extracts hashtags from a tweet article and returns them as tags.
 */
function hashtagsFromArticle(article: Element): ScrapedTag[] {
  const tags: ScrapedTag[] = [];
  for (const a of Array.from(article.querySelectorAll<HTMLAnchorElement>("a[href*='/hashtag/']"))) {
    const name = (a.textContent ?? "").replace(/^#/g, "").trim();
    if (name) {
      tags.push(new ScrapedTag(name));
    }
  }
  return tags;
}

/**
 * The canonical status url of a tweet article (legacy probe: the timestamp
 * link of the testid-era markup).
 */
function statusUrlFromArticle(article: Element): string | undefined {
  const statusLink = article.querySelector<HTMLAnchorElement>("a[href*='/status/'] time")?.parentElement as
    | HTMLAnchorElement
    | undefined;
  const href = statusLink?.getAttribute("href");
  if (href && href.indexOf("/status/") != -1) {
    return "https://x.com" + href.split("?")[0];
  }
  return undefined;
}

/**
 * Extracts the numeric status id from an x.com status path.
 */
function statusIdFromHref(href: string | null | undefined): string | undefined {
  return href?.match(/\/status\/(\d+)/)?.[1];
}

/**
 * The article's own status, on both markup generations.
 *
 * Legacy probe: the timestamp link, whose href is the article's permalink.
 *
 * The 2026-12 XDS redesign removed every data-testid attribute AND the
 * timestamp <time> element, so the own status is derived from link analysis:
 * all of the article's view links (the photo carousel /status/<id>/photo/<n>,
 * quotes, analytics, retweets) collapse onto one canonical status, while any
 * embedded quote card links at a DIFFERENT status. Candidates score by link
 * count, with bonuses for an exact permalink link (the copy-link shape, no
 * view suffix) and for the handle having a bare profile link in the article
 * (the author avatar/identity block). Ties go to the shortest url.
 */
function canonicalStatusFromArticle(article: Element): CanonicalStatus | undefined {
  const legacy = canonicalStatusFromHref(statusUrlFromArticle(article)?.replace(/^https:\/\/x\.com/, ""));
  if (legacy) {
    return legacy;
  }

  const candidates = new Map<string, { status: CanonicalStatus; count: number; exact: boolean; avatar: boolean }>();
  const profileHandles = new Set<string>();
  // The author identity block (avatar link) leads the tweet article: the
  // FIRST anchor's handle is a strong author signal - a quoted card's
  // identity never sits at position one.
  const authorHandle = article.querySelector("a[href^='/']")?.getAttribute("href")?.split("/")[1];
  for (const a of Array.from(article.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    const href = a.getAttribute("href") ?? "";
    const status = canonicalStatusFromHref(href);
    if (status) {
      const entry = candidates.get(status.url) ?? { status, count: 0, exact: false, avatar: false };
      entry.count += 1;
      if (href === `/${status.handle}/status/${status.id}`) {
        entry.exact = true;
      }
      candidates.set(status.url, entry);
    } else {
      const profile = href.match(/^\/([^/?#]+)/);
      if (profile) {
        profileHandles.add(profile[1]);
      }
    }
  }

  const score = (entry: { status: CanonicalStatus; count: number; exact: boolean; avatar: boolean }) =>
    entry.count +
    (entry.exact ? 2 : 0) +
    (entry.avatar ? 2 : 0) +
    (authorHandle && entry.status.handle === authorHandle ? 3 : 0);
  let best: { status: CanonicalStatus; count: number; exact: boolean; avatar: boolean } | undefined;
  for (const entry of candidates.values()) {
    entry.avatar = profileHandles.has(entry.status.handle);
    if (
      !best ||
      score(entry) > score(best) ||
      (score(entry) === score(best) && entry.status.url.length < best.status.url.length)
    ) {
      best = entry;
    }
  }
  return best?.status;
}

/**
 * The artist tag of a tweet article. The testid-less markup has no
 * User-Name identity block - the author handle rides on the canonical status
 * url. Legacy probe (User-Name) as fallback.
 */
function artistFromArticle(article: Element, canonical: CanonicalStatus | undefined): ScrapedTag | undefined {
  if (canonical) {
    return artistTagFromHandle(canonical.handle);
  }
  const authorLink = article.querySelector<HTMLAnchorElement>("div[data-testid='User-Name'] a[href^='/']");
  const handle = authorLink?.getAttribute("href")?.split("/")[1];
  if (handle) {
    return artistTagFromHandle(handle);
  }
  return undefined;
}

/**
 * The href of the page the grabbed element lives on.
 */
function pageUrlFrom(container: Element): string {
  return container.ownerDocument?.location?.href ?? "";
}

/**
 * True when the element belongs to the article's own status: elements inside
 * an embedded quote card resolve their closest status link to the QUOTED
 * status, not the article's canonical one. Without a canonical to compare
 * against (degenerate markup) everything passes.
 */
function ownStatusScope(element: Element, canonicalId: string | undefined): boolean {
  if (!canonicalId) {
    return true;
  }
  const statusId = statusIdFromHref(element.closest("a[href*='/status/']")?.getAttribute("href"));
  return !statusId || statusId === canonicalId;
}

/**
 * How much of an image's layout box intersects the viewport.
 *
 * 0 without layout metrics (documentElement size 0 in jsdom fixtures and some
 * headless setups) or for zero-sized boxes - callers must treat 0 everywhere
 * as "indistinguishable" and keep their legacy behavior.
 */
function viewportOverlapArea(image: HTMLImageElement): number {
  const rect = image.getBoundingClientRect();
  const doc = image.ownerDocument;
  const viewWidth = doc.documentElement?.clientWidth ?? 0;
  const viewHeight = doc.documentElement?.clientHeight ?? 0;
  if (rect.width <= 0 || rect.height <= 0 || viewWidth <= 0 || viewHeight <= 0) {
    return 0;
  }
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, viewWidth);
  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, viewHeight);
  return Math.max(right - left, 0) * Math.max(bottom - top, 0);
}

/**
 * The candidate actually rendered on screen: the one with the largest
 * viewport overlap. x.com's photo lightbox is a carousel whose navigated
 * slides STAY MOUNTED (parked fully offscreen left/right, the next photo
 * preloaded right of the viewport) in stale-first DOM order, so DOM order
 * alone picks the previously-viewed image. Tie-breaks toward DOM order.
 * Returns undefined when no candidate overlaps the viewport or layout
 * metrics are unavailable - callers keep their legacy behavior then.
 */
function pickFocusedImage(images: HTMLImageElement[]): HTMLImageElement | undefined {
  let best: HTMLImageElement | undefined = undefined;
  let bestArea = 0;
  for (const image of images) {
    const area = viewportOverlapArea(image);
    if (area > bestArea) {
      best = image;
      bestArea = area;
    }
  }
  return best;
}

/**
 * Photo urls of a tweet article with quoted-tweet media excluded: quote-card
 * media links point at the quoted status, not the article's own.
 *
 * Two markup generations:
 * - Legacy testid markup: media renders inside tweetPhoto wrappers; video
 *   player posters are excluded there (they belong to the video post).
 * - The 2026-12 XDS redesign removed every data-testid attribute: media imgs
 *   are plain and identified by their src path (pbs.twimg.com/media/...).
 *   Avatars (profile_images) and video posters (amplify_video_thumb) live
 *   under other path segments, so the path filter separates them.
 */
function ownPhotoUrls(article: Element, canonicalId: string | undefined): string[] {
  const seenUrls = new Set<string>();

  for (const img of Array.from(article.querySelectorAll<HTMLImageElement>("div[data-testid='tweetPhoto'] img"))) {
    const photo = img.closest("div[data-testid='tweetPhoto']");
    if (photo?.closest("[data-testid='testCondensedMedia']")) {
      continue;
    }
    if (img.closest("div[data-testid='videoPlayer']")) {
      continue;
    }
    if (photo?.querySelector("video")) {
      continue;
    }
    if (!ownStatusScope(img, canonicalId)) {
      continue;
    }
    const url = getOriginalImageUrl(img);
    if (url) {
      seenUrls.add(url.href);
    }
  }
  if (seenUrls.size > 0) {
    return [...seenUrls];
  }

  for (const img of Array.from(article.querySelectorAll<HTMLImageElement>("img[src*='pbs.twimg.com/media/']"))) {
    if (!ownStatusScope(img, canonicalId)) {
      continue;
    }
    const url = getOriginalImageUrl(img);
    if (url) {
      seenUrls.add(url.href);
    }
  }
  return [...seenUrls];
}

/**
 * The tweet's own video player container, if it renders one, on both markup
 * generations. Present before play - where the <video> may carry no src at
 * all and the poster still renders - so player presence alone is video
 * evidence. Players inside embedded quote cards are not the tweet's own
 * (their closest status link points at the quoted status).
 *
 * Probe order: the legacy videoPlayer testid, the redesign's
 * div[aria-label='Video'] wrapper, then a bare <video> fallback (A/B
 * layouts without any wrapper).
 */
function videoPlayerFromContainer(container: Element, canonicalId: string | undefined): Element | undefined {
  const legacy = Array.from(container.querySelectorAll("div[data-testid='videoPlayer']")).find((player) =>
    ownStatusScope(player, canonicalId),
  );
  if (legacy) {
    return legacy;
  }
  const labeled = Array.from(container.querySelectorAll("div[aria-label='Video']")).find((player) =>
    ownStatusScope(player, canonicalId),
  );
  if (labeled) {
    return labeled;
  }
  return Array.from(container.querySelectorAll("video")).find((video) => ownStatusScope(video, canonicalId));
}

/**
 * Placeholder media url of a video player: the <video>/<source> src (a blob:
 * MSE stream pointer once played), else the player's poster attribute, else
 * the poster img rendered inside the player. Whatever the DOM offers is fine -
 * the consumer's mp4 resolver replaces placeholders via the status permalink
 * in sources.
 */
function videoPlaceholderFromContainer(container: Element, canonicalId: string | undefined): string | undefined {
  const player = videoPlayerFromContainer(container, canonicalId);
  if (!player) {
    return undefined;
  }
  const video = player.tagName === "VIDEO" ? (player as HTMLVideoElement) : player.querySelector("video");
  if (!video) {
    // Pre-play wrapper without a <video>: the poster still renders as an img.
    return player.querySelector<HTMLImageElement>("img")?.getAttribute("src") ?? undefined;
  }
  const src = video.getAttribute("src") || video.querySelector("source")?.getAttribute("src");
  if (src) {
    return src;
  }
  const poster = video.getAttribute("poster");
  if (poster) {
    return poster;
  }
  return player.querySelector<HTMLImageElement>("img")?.getAttribute("src") ?? undefined;
}

export default class Twitter extends ScrapeEngineBase {
  name = "twitter";
  features: ScrapeEngineFeature[] = ["content", "tags", "tag_category", "source"];
  notes = [
    "Hashtags become tags and the author's handle becomes an artist tag.",
    "Video posts (played or not) carry a placeholder media url - the consumer resolves the real mp4 via the status permalink.",
  ];
  supportedHosts = ["twitter.com", "mobile.twitter.com", "x.com"];

  /**
   * Container resolution for context-menu element grabs, in priority order:
   * 1. the tweet article - UNLESS the clicked element sits inside an embedded
   *    quote card, in which case the card is the post (right-clicking the
   *    quoted art or text grabs the quoted tweet),
   * 2. the lightbox dialog (focused-image clicks land outside any article).
   *
   * Legacy probe first (testid-era markup), then plain articles - the XDS
   * redesign renders tweets as <article> without any testid.
   *
   * Quote detection is status-id based on purpose: the card's
   * testCondensedMedia testid is an A/B flag and cannot be relied on. The card
   * is found by climbing to the outermost ancestor that contains only FOREIGN
   * status links (links into a status other than the article's own): the next
   * level up always also contains the article's own landmarks. This covers
   * quoted text too, which is not itself wrapped in a status link.
   *
   * The profile media tab's grid has no articles at all: each cell image sits
   * in its own /status/<id>/photo/<n> anchor inside a cellInnerDiv list item.
   * When no document article carries the anchor's status and no lightbox is
   * open, that anchor itself is the post container (scrapeQuoteCard reads its
   * href and its img).
   */
  findPostContainer(target: Element): Element | null {
    const article = target.closest("article[data-testid='tweet']") ?? target.closest("article");
    if (!article) {
      // The XDS timeline wraps a tweet's media region (and, on some layouts,
      // the whole card) in full-cover link overlays - a[aria-hidden]
      // [class*="inset-0"], href = /<handle>/status/<id>[/photo/<n>] - that
      // live OUTSIDE the article subtree: right-clicks on covered regions
      // resolve to them, with no article ancestor to climb to. The overlay's
      // own href names the owning status; the document's article with the
      // matching canonical status is the container.
      const doc = target.ownerDocument;
      const statusAnchor = target.closest("a[href*='/status/']");
      const overlayStatus = canonicalStatusFromHref(statusAnchor?.getAttribute("href"));
      if (doc && overlayStatus) {
        let best: Element | undefined;
        for (const candidate of Array.from(doc.querySelectorAll("article"))) {
          const canonical = canonicalStatusFromArticle(candidate);
          if (canonical?.id !== overlayStatus.id) {
            continue;
          }
          best = candidate;
          if (canonical.handle === overlayStatus.handle) {
            break;
          }
        }
        if (best) {
          return best;
        }
      }
      const dialog = target.closest("div[role=dialog]");
      if (dialog) {
        return dialog;
      }
      // No article carries the status and no lightbox is open: the anchor is
      // the post (media-tab grid cell). Only for canonical status hrefs -
      // anything else is not a permalink and would scrape without a source.
      if (statusAnchor && overlayStatus) {
        return statusAnchor;
      }
      return null;
    }

    const ownStatusId = canonicalStatusFromArticle(article)?.id;
    if (ownStatusId) {
      let node: Element = target;
      let card: Element | null = null;
      while (true) {
        const parent = node.parentElement;
        if (!parent || parent === article) {
          break;
        }
        // "Contains status links" includes the parent itself: the clicked
        // image's parent is often the status link, which querySelectorAll
        // alone would miss.
        const statusLinks = parent.matches("a[href*='/status/']")
          ? [parent as HTMLAnchorElement, ...Array.from(parent.querySelectorAll("a[href*='/status/']"))]
          : Array.from(parent.querySelectorAll("a[href*='/status/']"));
        // Climb through link-less structural wrappers; remember the outermost
        // ancestor holding only foreign status links; stop at the first
        // ancestor that also carries the article's OWN status links (its
        // layout), which is exactly the card boundary.
        if (statusLinks.some((link) => statusIdFromHref(link.getAttribute("href")) === ownStatusId)) {
          break;
        }
        if (statusLinks.length > 0) {
          card = parent;
        }
        node = parent;
      }
      if (card) {
        // Cap at the A/B card testid when present - it is the tighter container.
        return card.closest("[data-testid='testCondensedMedia']") ?? card;
      }
    }

    return article;
  }

  scrapeElement(container: Element): ScrapeResult {
    if (container.matches("article")) {
      return this.scrapeTweetArticle(container);
    }
    if (container.getAttribute("role") === "dialog") {
      return this.scrapeLightbox(container);
    }
    // Quote cards (testid or bare link-parent wrappers alike).
    return this.scrapeQuoteCard(container);
  }

  /**
   * Scrapes a condensed quote card as a post of its own. The card carries no
   * author identity - handle and permalink both come from its single status
   * link (<author>/status/<id>/photo/1). The container itself may BE that
   * link: the profile media tab's cells resolve to their /status/ wrapper
   * anchor (querySelector only sees descendants, so the container's own href
   * must be probed too).
   */
  private scrapeQuoteCard(card: Element): ScrapeResult {
    const result = new ScrapeResult(this.name);

    const statusLink = card.matches("a[href*='/status/']")
      ? (card as HTMLAnchorElement)
      : card.querySelector<HTMLAnchorElement>("a[href*='/status/']");
    const match = statusLink?.getAttribute("href")?.match(/\/([^/]+)\/status\/(\d+)/);
    const source = match ? `https://x.com/${match[1]}/status/${match[2]}` : undefined;
    const artist = match ? artistTagFromHandle(match[1]) : undefined;

    // Legacy testid markup first; the testid-less redesign serves plain
    // media imgs (src path shape), quote card or not.
    let imgs = Array.from(card.querySelectorAll<HTMLImageElement>("div[data-testid='tweetPhoto'] img"));
    if (imgs.length == 0) {
      imgs = Array.from(card.querySelectorAll<HTMLImageElement>("img[src*='pbs.twimg.com/media/']"));
    }
    for (const img of imgs) {
      const contentUrl = getOriginalImageUrl(img);
      if (!contentUrl) {
        continue;
      }
      const post = new ScrapedPost();
      post.pageUrl = source ?? pageUrlFrom(card);
      post.contentUrl = contentUrl.href;
      post.contentType = "image";
      post.sources = source ? [source] : [];
      post.tags = artist ? [artist] : [];
      post.uploadMode = "content";
      result.tryAddPost(post);
    }

    return result;
  }

  private scrapeTweetArticle(article: Element): ScrapeResult {
    const result = new ScrapeResult(this.name);
    const canonical = canonicalStatusFromArticle(article);
    const artist = artistFromArticle(article, canonical);
    const hashtags = hashtagsFromArticle(article);
    const source = canonical?.url;
    const tags = artist ? hashtags.concat([artist]) : hashtags.slice();
    // Element grabs identify ONE post: pageUrl is its canonical permalink (not
    // the browsing page), so the popup's append-page-url-to-source dedup never
    // adds timeline/profile noise to the source.
    const pageUrl = source ?? pageUrlFrom(article);

    for (const contentUrl of ownPhotoUrls(article, canonical?.id)) {
      const post = new ScrapedPost();
      post.pageUrl = pageUrl;
      post.contentUrl = contentUrl;
      post.contentType = "image";
      post.sources = source ? [source] : [];
      post.tags = tags.slice();
      // Twitter's CDNs intermittently 403 server-side downloads (rate limits
      // and header filtering) - the client fetches the bytes instead.
      post.uploadMode = "content";
      result.tryAddPost(post);
    }

    // Video posts: the real mp4 never reaches the DOM. Played players carry a
    // blob: stream pointer, unplayed ones only a poster still - either way the
    // post carries the placeholder and the consumer's API resolver swaps in
    // the true mp4 via the status permalink. Mixed photo+video tweets emit
    // their photos AND the video.
    const videoPlaceholder = videoPlaceholderFromContainer(article, canonical?.id);
    if (videoPlaceholder) {
      const post = new ScrapedPost();
      post.pageUrl = pageUrl;
      post.contentUrl = videoPlaceholder;
      post.contentType = "video";
      post.sources = source ? [source] : [];
      post.tags = tags.slice();
      // Same client-fetch convention as every twimg post above.
      post.uploadMode = "content";
      result.tryAddPost(post);
    }

    return result;
  }

  /**
   * Scrapes the photo lightbox dialog: the focused medium plus metadata from
   * the focused tweet's article. The remaining articles are the reply thread
   * and must not leak in.
   *
   * Focused-medium probes, in order:
   * 1. legacy media-pane wrappers (testid-era markup),
   * 2. the redesign's carousel - slides stay mounted and the focused one is
   *    the listitem WITHOUT aria-hidden (deterministic, no layout needed),
   * 3. any media img in the dialog, focused by viewport overlap (markup-drift
   *    fallback; legacy all-slides behavior without layout metrics).
   */
  private scrapeLightbox(dialog: Element): ScrapeResult {
    const result = new ScrapeResult(this.name);

    const article =
      dialog.querySelector("article[data-testid='tweet']") ??
      dialog.querySelector("article:not([role='none'])") ??
      dialog.querySelector("article");
    const canonical = article ? canonicalStatusFromArticle(article) : undefined;
    const artist = artistFromArticle(article ?? dialog, canonical);
    const hashtags = article ? hashtagsFromArticle(article) : [];
    const source = canonical?.url;
    const tags = artist ? hashtags.concat([artist]) : hashtags.slice();
    const pageUrl = source ?? pageUrlFrom(dialog);

    const seenUrls = new Set<string>();
    const addPost = (contentUrl: string) => {
      if (!contentUrl || seenUrls.has(contentUrl)) {
        return;
      }
      seenUrls.add(contentUrl);

      const post = new ScrapedPost();
      post.pageUrl = pageUrl;
      post.contentUrl = contentUrl;
      post.contentType = "image";
      post.sources = source ? [source] : [];
      post.tags = tags.slice();
      post.uploadMode = "content";
      result.tryAddPost(post);
    };

    // Focused image in the media pane (outside any article). Query the pane,
    // not the dialog: reply tweets inside the thread also carry images and
    // must not leak into the lightbox grab.
    let focusedImgs = Array.from(dialog.querySelectorAll<HTMLImageElement>("div[aria-label='Image'] img"));
    if (focusedImgs.length == 0) {
      focusedImgs = Array.from(dialog.querySelectorAll<HTMLImageElement>("div[data-testid='swipe-to-dismiss'] img"));
    }
    if (focusedImgs.length == 0) {
      focusedImgs = Array.from(
        dialog.querySelectorAll<HTMLImageElement>(
          "div[aria-roledescription='carousel'] div[role='listitem']:not([aria-hidden='true']) img[src*='pbs.twimg.com/media/']",
        ),
      );
    }
    if (focusedImgs.length == 0) {
      focusedImgs = Array.from(dialog.querySelectorAll<HTMLImageElement>("img[src*='pbs.twimg.com/media/']"));
    }

    // The lightbox media pane is a carousel that keeps every navigated slide
    // mounted (parked offscreen left/right, next photo preloaded right) in
    // stale-first DOM order. Element grabs identify ONE post: the slide
    // actually on screen. The redesign's aria-hidden probe resolves this
    // deterministically; without it (or without layout metrics, jsdom
    // fixtures) the legacy all-slides behavior is kept.
    const onScreenImg = pickFocusedImage(focusedImgs);
    const targets = onScreenImg ? [onScreenImg] : focusedImgs;
    for (const img of targets) {
      const url = getOriginalImageUrl(img);
      if (url) {
        addPost(url.href);
      }
    }

    // No focused image reachable - fall back to the focused tweet's own photos.
    if (result.posts.length == 0 && article) {
      for (const contentUrl of ownPhotoUrls(article, canonical?.id)) {
        addPost(contentUrl);
      }
    }

    // Video lightbox: the media pane holds a player instead of images - emit
    // the placeholder (blob: stream pointer, or just the poster still before
    // play) for the consumer's mp4 resolver. Gated on no photos: the lightbox
    // shows ONE focused medium, and a photo grab must not drag the tweet's
    // video in with it.
    if (result.posts.length == 0 && article) {
      const videoPlaceholder = videoPlaceholderFromContainer(dialog, canonical?.id);
      if (videoPlaceholder) {
        const post = new ScrapedPost();
        post.pageUrl = pageUrl;
        post.contentUrl = videoPlaceholder;
        post.contentType = "video";
        post.sources = source ? [source] : [];
        post.tags = tags.slice();
        post.uploadMode = "content";
        result.tryAddPost(post);
      }
    }

    return result;
  }

  scrapeDocument(document: Document): ScrapeResult {
    const result = new ScrapeResult(this.name);
    const seenUrls = new Set<string>();

    // If a modal dialog is open (tweet detail view / photo lightbox), only scrape inside of it.
    // Otherwise we would pick up unrelated tweets from the timeline behind the dialog.
    const dialogs = Array.from(document.querySelectorAll("div[role=dialog]"));
    const dialog = dialogs.length > 0 ? dialogs[dialogs.length - 1] : undefined;
    const scope = dialog ?? document;

    const addPost = (contentUrl: string, contentType: "image" | "video", tags: ScrapedTag[], source: string) => {
      if (seenUrls.has(contentUrl)) {
        return;
      }
      seenUrls.add(contentUrl);

      const post = new ScrapedPost();
      // Same convention as the element grabs: pageUrl is the post's canonical
      // permalink, not the raw browsing page
      post.pageUrl = source;
      post.contentUrl = contentUrl;
      post.contentType = contentType;
      post.sources = [source];
      post.tags = tags.slice();
      // twimg (pbs.twimg.com) intermittently 403s non-browser fetches, so the
      // szurubooru server may be unable to download these urls - the consumer
      // fetches the bytes itself instead (video.twimg.com would also work in
      // url mode, but one mode per site keeps behavior predictable). Matches
      // the element-grab paths above.
      post.uploadMode = "content";
      result.tryAddPost(post);
    };

    // Focused medium in the photo lightbox, hoisted so consumers default to
    // the on-screen slide; the legacy sweep (parked slides, thread photos)
    // follows. Probes: legacy wrappers first, then the testid-less carousel's
    // focused slide (the listitem without aria-hidden).
    if (dialog) {
      let lightboxImgs = Array.from(dialog.querySelectorAll<HTMLImageElement>("img[alt='Image']"));
      // Legacy selector for the focused image on older desktop markup.
      const centerImg = document.querySelector<HTMLImageElement>(
        "div[role=dialog] div[role=dialog] div[aria-label=Image] img",
      );
      if (centerImg) {
        lightboxImgs.push(centerImg);
      }
      const focusedSlide = Array.from(
        dialog.querySelectorAll<HTMLImageElement>(
          "div[aria-roledescription='carousel'] div[role='listitem']:not([aria-hidden='true']) img[src*='pbs.twimg.com/media/']",
        ),
      );
      if (focusedSlide.length > 0) {
        const rest = Array.from(dialog.querySelectorAll<HTMLImageElement>("img[src*='pbs.twimg.com/media/']")).filter(
          (img) => !focusedSlide.includes(img),
        );
        lightboxImgs = [...focusedSlide, ...lightboxImgs, ...rest];
      }
      const onScreenImg = pickFocusedImage(lightboxImgs);
      const orderedImgs = onScreenImg
        ? [onScreenImg, ...lightboxImgs.filter((img) => img !== onScreenImg)]
        : lightboxImgs;
      for (const img of orderedImgs) {
        const url = getOriginalImageUrl(img);
        if (url) {
          // Attribution root: the img's own article when it renders inside
          // one (thread media), else the dialog itself - the focused tweet's
          // article links are still inside the dialog even when the slide is
          // not inside the article.
          const attributionRoot = img.closest("article") ?? dialog;
          const canonical = canonicalStatusFromArticle(attributionRoot);
          const articleArtist = artistFromArticle(attributionRoot, canonical);
          const articleHashtags = hashtagsFromArticle(attributionRoot);
          const articleTags = articleArtist ? articleHashtags.concat([articleArtist]) : articleHashtags.slice();
          addPost(url.href, "image", articleTags, canonical?.url ?? document.location.href);
        }
      }
    }

    // Images and videos inside tweet articles. Every article derives its own
    // canonical status - timeline pages mix many authors, and quoted-card
    // media (closest status link = the quoted status) is excluded per article.
    const articles = Array.from(scope.querySelectorAll("article"));
    for (const tweetArticle of articles) {
      const canonical = canonicalStatusFromArticle(tweetArticle);
      const articleArtist = artistFromArticle(tweetArticle, canonical);
      const articleHashtags = hashtagsFromArticle(tweetArticle);
      const articleTags = articleArtist ? articleHashtags.concat([articleArtist]) : articleHashtags.slice();
      const articleSource = canonical?.url ?? document.location.href;

      for (const contentUrl of ownPhotoUrls(tweetArticle, canonical?.id)) {
        addPost(contentUrl, "image", articleTags, articleSource);
      }

      const videoPlaceholder = videoPlaceholderFromContainer(tweetArticle, canonical?.id);
      if (videoPlaceholder) {
        addPost(videoPlaceholder, "video", articleTags, articleSource);
      }
    }

    return result;
  }
}
