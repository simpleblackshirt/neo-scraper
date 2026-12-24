import { ScrapeEngineBase, ScrapeResult, ScrapedPost, ScrapedTag, ScrapeEngineFeature } from "../ScrapeEngine.js";
import { guessContentType } from "../Utility.js";

/**
 * Strips the rendition suffix from a bilibili CDN image url to get the
 * original upload:
 * https://i0.hdslb.com/bfs/new_dyn/x.png@380w_560h_1e_1c.webp
 * -> https://i0.hdslb.com/bfs/new_dyn/x.png
 * The suffix sits at the url end: @-tokens of dimensions and rendition
 * options, newer renditions ending in an explicit format (.webp/.avif/...),
 * older album renditions formatless (x.png@1416w_798h_1c). The strip
 * therefore matches any @-suffix over rendition-grammar chars that carries
 * at least one digit - bfs base names never contain @ - so both shapes
 * collapse onto the original. Original urls without a suffix pass through
 * unchanged. Exported for the extension's tier-1 URL rewrite resolvers,
 * which run in the background without a DOM.
 */
export function upgradeBiliImageUrl(url: string): string {
  return url.replace(/@[\w!.-]*\d[\w!.-]*$/, "");
}

/**
 * The bfs content paths that hold post artwork, served by both media CDNs
 * (hdslb.com and biliimg.com - older dynamics host on album.biliimg.com).
 * Everything else under the CDNs is page chrome: /bfs/face/ avatars,
 * /bfs/vip/ and /bfs/banner/ decorations, /bfs/emote/ emoticons, /bfs/static/
 * UI assets. Exported for the extension's tier-1 URL rewrite resolvers.
 */
export const biliContentMediaPath = /^\/bfs\/(new_dyn|article|album)\//i;

/** True when hostname is either bilibili media CDN itself or a subdomain. */
const biliMediaHost = /(^|\.)(?:hdslb|biliimg)\.com$/i;

function isBiliContentUrl(url: string, baseUrl: string): boolean {
  try {
    const parsed = new URL(url, baseUrl);
    return biliMediaHost.test(parsed.hostname) && biliContentMediaPath.test(parsed.pathname);
  } catch {
    return false;
  }
}

/**
 * Resolves a possibly relative/protocol-relative URL against the page URL.
 */
function absoluteUrl(url: string, baseUrl: string): string {
  try {
    return new URL(url, baseUrl).href;
  } catch {
    return url;
  }
}

/**
 * The opus id from a path segment (/opus/<id>), on any bilibili host.
 */
function opusIdFromPath(path: string): string | undefined {
  return /^\/opus\/(\d+)/.exec(path)?.[1];
}

/**
 * The opus id from an href shape as the DOM renders it: absolute
 * (https://www.bilibili.com/opus/<id>), protocol-relative
 * (//www.bilibili.com/opus/<id>) or site-relative (/opus/<id>).
 */
function opusIdFromHref(href: string | null | undefined): string | undefined {
  if (!href) {
    return undefined;
  }
  return /(?:https?:)?\/\/[^/]*bilibili\.com\/opus\/(\d+)/.exec(href)?.[1] ?? /^\/opus\/(\d+)/.exec(href)?.[1];
}

/**
 * The opus gallery listing page (space.bilibili.com/<uid>/upload/opus), with
 * an optional locale segment before the uid (the space SPA rewrites
 * /<uid>/upload/opus to /zh-Hans/<uid>/upload/opus on navigation).
 */
function isGalleryPath(path: string): boolean {
  return /(?:^|\/)\d+\/upload\/opus\/?$/.test(path);
}

/** True when hostname is bilibili.com itself or any subdomain of it. */
function isBilibiliHost(hostname: string): boolean {
  return hostname == "bilibili.com" || hostname.endsWith(".bilibili.com");
}

// ---------------------------------------------------------------------------
// __INITIAL_STATE__ parsing. Content scripts cannot access the page's
// JavaScript globals, and the state script is REMOVED from the DOM after the
// bili-mirror hydration on live pages - it only exists in statically fetched
// HTML. Every reader falls back to the rendered DOM, which always exists.
// The payload is plain JSON (no undefined/new Set() values), so no
// sanitization is needed - only a brace-balanced slice, because the script
// text continues after the closing brace.
// ---------------------------------------------------------------------------

interface OpusPic {
  url?: string;
  width?: number;
  height?: number;
}

interface OpusParagraph {
  para_type?: number;
  // Observed payload shape (pic.pics); the docs also list a pics field.
  pic?: { pics?: OpusPic[] };
  pics?: OpusPic[];
}

interface OpusModule {
  module_type?: string;
  module_author?: { name?: string; mid?: number; jump_url?: string };
  module_topic?: { name?: string };
  module_title?: { text?: string };
  module_top?: { display?: { album?: { pics?: OpusPic[] } } };
  module_content?: { paragraphs?: OpusParagraph[] };
}

interface OpusState {
  id?: string;
  detail?: {
    id_str?: string;
    basic?: { title?: string; uid?: string };
    modules?: OpusModule[];
  };
}

/** Returns the JSON object literal starting at `start`, sliced by brace balance. */
function sliceJsonObject(text: string, start: number): string | undefined {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (c == "\\") {
        esc = true;
      } else if (c == '"') {
        inStr = false;
      }
      continue;
    }
    if (c == '"') {
      inStr = true;
    } else if (c == "{") {
      depth++;
    } else if (c == "}") {
      depth--;
      if (depth == 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return undefined;
}

interface OpusMetadata {
  artist?: ScrapedTag;
  topics: ScrapedTag[];
}

function metadataFromState(state: OpusState | undefined): OpusMetadata {
  const metadata: OpusMetadata = { topics: [] };
  for (const module of state?.detail?.modules ?? []) {
    if (module.module_type == "MODULE_TYPE_AUTHOR") {
      const author = module.module_author;
      if (author?.name) {
        const profileUrl = author.mid ? "https://space.bilibili.com/" + author.mid : undefined;
        metadata.artist = new ScrapedTag(author.name, "artist", profileUrl);
      }
    }
    if (module.module_type == "MODULE_TYPE_TOPIC" && module.module_topic?.name) {
      metadata.topics.push(new ScrapedTag(module.module_topic.name));
    }
  }
  return metadata;
}

/**
 * The artwork urls from the state's own media fields (the top album of
 * pure-image dynamics and the content's pic paragraphs).
 */
function picsFromState(state: OpusState | undefined): OpusPic[] {
  const pics: OpusPic[] = [];
  for (const module of state?.detail?.modules ?? []) {
    if (module.module_type == "MODULE_TYPE_TOP") {
      pics.push(...(module.module_top?.display?.album?.pics ?? []));
    }
    if (module.module_type == "MODULE_TYPE_CONTENT") {
      for (const paragraph of module.module_content?.paragraphs ?? []) {
        pics.push(...(paragraph.pic?.pics ?? paragraph.pics ?? []));
      }
    }
  }
  return pics;
}

/**
 * The post's canonical source url: https://www.bilibili.com/opus/<id>. Built
 * from the browsing path (any bilibili host, query noise stripped); the id is
 * authoritative on opus pages and gallery permalinks alike.
 */
function canonicalSource(location: Location): string | undefined {
  const id = opusIdFromPath(location.pathname);
  return id ? "https://www.bilibili.com/opus/" + id : undefined;
}

/**
 * Image url candidates of one <img>: the rendered src, the lazy-load
 * attributes and the <picture> sibling <source> srcsets (the album renders
 * avif/webp <source> variants next to the webp <img> src; all collapse onto
 * the same original after the rendition upgrade, but before the upgrade the
 * <img> src may be empty while a <source> already carries the url).
 */
function imgUrlCandidates(img: HTMLImageElement): string[] {
  const candidates = [img.getAttribute("src"), img.getAttribute("data-src")].filter(
    (x): x is string => x != undefined && x.length > 0,
  );
  for (const source of Array.from(img.closest("picture")?.querySelectorAll("source") ?? [])) {
    const srcset = source.getAttribute("srcset");
    const url = srcset?.split(",")[0]?.trim().split(/\s+/)[0];
    if (url) {
      candidates.push(url);
    }
  }
  return candidates;
}

/**
 * The original-quality content urls of every artwork image in the scope, in
 * DOM order and deduped. Avatars, emoticons and page chrome are excluded via
 * the bfs content-path allowlist.
 */
function contentUrlsFromScope(scope: Element | Document, baseUrl: string): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const img of Array.from(scope.querySelectorAll("img"))) {
    for (const candidate of imgUrlCandidates(img)) {
      const absolute = absoluteUrl(candidate, baseUrl);
      if (!isBiliContentUrl(absolute, baseUrl)) {
        continue;
      }
      const contentUrl = upgradeBiliImageUrl(absolute);
      if (!seen.has(contentUrl)) {
        seen.add(contentUrl);
        urls.push(contentUrl);
      }
    }
  }
  return urls;
}

function metadataFromDom(scope: Element | Document): OpusMetadata {
  const metadata: OpusMetadata = { topics: [] };
  const authorName = scope.querySelector(".opus-module-author__name")?.textContent?.trim();
  if (authorName) {
    metadata.artist = new ScrapedTag(authorName, "artist");
  }
  for (const topicEl of Array.from(scope.querySelectorAll(".opus-module-topic"))) {
    const name = (topicEl.textContent ?? "").replace(/^#+/g, "").replace(/#+$/g, "").trim();
    if (name && !metadata.topics.some((x) => x.name == name)) {
      metadata.topics.push(new ScrapedTag(name));
    }
  }
  return metadata;
}

/**
 * The UP uid of a gallery page, from the listing path
 * (space.bilibili.com/<uid>/upload/opus, locale segment tolerated).
 */
function galleryUidFromPath(path: string): string | undefined {
  return /(?:^|\/)(\d+)\/upload\/opus/.exec(path)?.[1];
}

/**
 * The UP display name of a space page, from the document title. The title
 * carries the name even on risk-controlled (logged-out) page loads, where
 * the rendered header is not. Locale formats observed live (2026-12-19):
 * zh-Hans: "柚黧Yoona的个人空间-柚黧Yoona个人主页-哔哩哔哩视频"
 * en:      "柚黧Yoona Articles - 柚黧Yoona Column Posts - Collection - Bilibili Video"
 * No known format -> no artist tag (the uid alone would make a numeric tag
 * name).
 */
function artistFromSpaceTitle(title: string): string | undefined {
  return (
    /^(.+?)的个人空间/.exec(title)?.[1]?.trim() ||
    /^(.+?)\s+(?:Articles|Column\s+Posts)\s+-/.exec(title)?.[1]?.trim() ||
    undefined
  );
}

/**
 * The gallery page's artist: the rendered header name first (locale-
 * independent; verified as .nickname on loaded pages), then the title parse
 * (covers risk-controlled loads whose header never mounts). Profile url from
 * the uid in the listing path.
 */
function artistForGallery(document: Document): ScrapedTag | undefined {
  const name =
    document.querySelector(".nickname")?.textContent?.trim() || artistFromSpaceTitle(document.title) || undefined;
  if (!name) {
    return undefined;
  }
  const uid = galleryUidFromPath(document.location.pathname);
  return new ScrapedTag(name, "artist", uid ? "https://space.bilibili.com/" + uid : undefined);
}

export default class Bilibili extends ScrapeEngineBase {
  name = "bilibili";
  features: ScrapeEngineFeature[] = ["content", "tags", "tag_category", "source"];
  notes = [
    "The author's name becomes an artist tag (with a space.bilibili.com profile url when the state payload carries the uid; gallery grabs take both from the space page's uid and title).",
    "Topics become tags; multi-image posts are scraped as multiple posts.",
    "The state script is removed from the live DOM after hydration - metadata falls back to the rendered DOM there.",
  ];
  supportedHosts = ["bilibili.com"];

  canImport(url: Location): boolean {
    return isBilibiliHost(url.hostname) && (opusIdFromPath(url.pathname) != undefined || isGalleryPath(url.pathname));
  }

  scrapeDocument(document: Document): ScrapeResult {
    if (isGalleryPath(document.location.pathname)) {
      return this.scrapeGallery(document);
    }
    return this.scrapeOpusPage(document);
  }

  /**
   * Scrapes an opus detail page (www.bilibili.com/opus/<id>): all artwork of
   * the one post. Metadata comes from the state payload when the page still
   * carries it (statically fetched HTML) and falls back to the rendered DOM
   * (live pages strip the state script after hydration); artwork comes from
   * the rendered album, with the state's pics as backstop.
   */
  private scrapeOpusPage(document: Document): ScrapeResult {
    const result = new ScrapeResult(this.name);
    const source = canonicalSource(document.location);
    if (!source) {
      this.log("Not an opus detail page, skipping.");
      return result;
    }

    const state = this.getInitialState(document);
    const metadata = state ? metadataFromState(state) : metadataFromDom(document);
    const tags = [...metadata.topics, ...(metadata.artist ? [metadata.artist] : [])].slice();

    const baseUrl = document.location.href;
    const scope = document.querySelector(".opus-detail, .bili-opus-view") ?? document;
    const contentUrls = contentUrlsFromScope(scope, baseUrl);
    if (contentUrls.length == 0) {
      for (const pic of picsFromState(state)) {
        if (!pic.url) {
          continue;
        }
        const contentUrl = upgradeBiliImageUrl(absoluteUrl(pic.url, baseUrl));
        if (isBiliContentUrl(contentUrl, baseUrl) && !contentUrls.includes(contentUrl)) {
          contentUrls.push(contentUrl);
        }
      }
    }

    for (const contentUrl of contentUrls) {
      const post = new ScrapedPost();
      post.pageUrl = source;
      post.contentUrl = contentUrl;
      post.contentType = guessContentType(contentUrl);
      post.sources = [source];
      post.tags = tags.slice();
      // hdslb.com 403s requests carrying a foreign Referer, so the szuru
      // server may be unable to download these urls - the client fetches the
      // bytes itself instead.
      post.uploadMode = "content";
      post.referrer = "https://www.bilibili.com/";
      result.tryAddPost(post);
    }

    if (result.posts.length == 0) {
      this.log("Couldn't find opus artwork.");
    }
    return result;
  }

  /**
   * Scrapes the space gallery listing (space.bilibili.com/<uid>/upload/opus):
   * one post per card artwork, sourced to the card's own opus permalink and
   * tagged with the space owner as artist. Cards are resolved by permalink
   * proximity, not by class name - the innermost ancestor that carries both
   * an /opus/ permalink and content artwork is the card.
   */
  private scrapeGallery(document: Document): ScrapeResult {
    const result = new ScrapeResult(this.name);
    const baseUrl = document.location.href;
    const artist = artistForGallery(document);
    const seen = new Set<string>();

    for (const img of Array.from(document.querySelectorAll("img"))) {
      const card = galleryCardFrom(img);
      if (!card) {
        continue;
      }
      const id = opusIdFromCard(card);
      if (!id) {
        continue;
      }
      const source = "https://www.bilibili.com/opus/" + id;
      for (const contentUrl of contentUrlsFromScope(card, baseUrl)) {
        const key = id + " " + contentUrl;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        const post = new ScrapedPost();
        post.pageUrl = source;
        post.contentUrl = contentUrl;
        post.contentType = guessContentType(contentUrl);
        post.sources = [source];
        post.tags = artist ? [artist] : [];
        // The full version of the pic, fetched by the client (see
        // scrapeOpusPage for the hotlink rationale).
        post.uploadMode = "content";
        post.referrer = "https://www.bilibili.com/";
        result.tryAddPost(post);
      }
    }
    return result;
  }

  /**
   * The state payload of statically fetched opus pages. The live DOM has the
   * script removed after hydration (see class notes).
   */
  private getInitialState(document: Document): OpusState | undefined {
    for (const script of Array.from(document.querySelectorAll("script"))) {
      const text = script.textContent ?? "";
      const markerIndex = text.indexOf("window.__INITIAL_STATE__=");
      if (markerIndex == -1) {
        continue;
      }
      const start = text.indexOf("{", markerIndex);
      const json = start != -1 ? sliceJsonObject(text, start) : undefined;
      if (!json) {
        continue;
      }
      try {
        return JSON.parse(json) as OpusState;
      } catch (ex) {
        this.log("Couldn't parse __INITIAL_STATE__. " + ex);
      }
    }
    return undefined;
  }

  /**
   * Container resolution for context-menu element grabs, in priority order:
   * 1. the full-screen PhotoSwipe viewer (查看大图): attached to <body>,
   *    outside the opus root, one .pswp__item per slide with only the current
   *    slide holding an <img> at the original rendition,
   * 2. the expanded in-album lightbox (.bili-album__watch): its __content
   *    holds the viewed image; the __track filmstrip holds every thumbnail
   *    and must not leak into the grab,
   * 3. the gallery card (space upload/opus grid), by permalink proximity,
   * 4. the opus detail root (the whole post: album, author, topic).
   */
  findPostContainer(target: Element): Element | null {
    const pswpItem = target.closest(".pswp__item");
    if (pswpItem) {
      return pswpItem;
    }
    const watchContent = target.closest(".bili-album__watch__content");
    if (watchContent) {
      return watchContent;
    }
    const card = galleryCardFrom(target);
    if (card) {
      return card;
    }
    return target.closest(".opus-detail, .bili-opus-view");
  }

  scrapeElement(container: Element): ScrapeResult {
    if (container.matches(".pswp__item, .bili-album__watch__content")) {
      return this.scrapeLightbox(container);
    }
    if (container.matches(".opus-detail, .bili-opus-view")) {
      return this.scrapeOpusRoot(container);
    }
    return this.scrapeGalleryCard(container);
  }

  /**
   * Scrapes a lightbox slide (full-screen pswp item or in-album watch
   * content): the ONE viewed image. The overlay renders no metadata, so
   * author/topic/source come from the underlying opus page's document - the
   * contract's "only look inside the container" applies to post media, while
   * the lightbox by construction sits outside every metadata container.
   */
  private scrapeLightbox(container: Element): ScrapeResult {
    const result = new ScrapeResult(this.name);
    const document = container.ownerDocument;
    if (!document) {
      return result;
    }
    const source = canonicalSource(document.location);
    if (!source) {
      return result;
    }

    const state = this.getInitialState(document);
    const metadata = state ? metadataFromState(state) : metadataFromDom(document);
    const tags = [...metadata.topics, ...(metadata.artist ? [metadata.artist] : [])].slice();

    for (const contentUrl of contentUrlsFromScope(container, document.location.href)) {
      const post = new ScrapedPost();
      post.pageUrl = source;
      post.contentUrl = contentUrl;
      post.contentType = guessContentType(contentUrl);
      post.sources = [source];
      post.tags = tags.slice();
      post.uploadMode = "content";
      post.referrer = "https://www.bilibili.com/";
      result.tryAddPost(post);
    }
    return result;
  }

  /**
   * Scrapes the opus detail root found for element grabs: the same scrape as
   * the document path, scoped to the root (all album images).
   */
  private scrapeOpusRoot(root: Element): ScrapeResult {
    const document = root.ownerDocument;
    if (!document) {
      return new ScrapeResult(this.name);
    }
    const result = new ScrapeResult(this.name);
    const source = canonicalSource(document.location);
    if (!source) {
      return result;
    }

    const state = this.getInitialState(document);
    const metadata = state ? metadataFromState(state) : metadataFromDom(root);
    const tags = [...metadata.topics, ...(metadata.artist ? [metadata.artist] : [])].slice();

    for (const contentUrl of contentUrlsFromScope(root, document.location.href)) {
      const post = new ScrapedPost();
      post.pageUrl = source;
      post.contentUrl = contentUrl;
      post.contentType = guessContentType(contentUrl);
      post.sources = [source];
      post.tags = tags.slice();
      post.uploadMode = "content";
      post.referrer = "https://www.bilibili.com/";
      result.tryAddPost(post);
    }
    return result;
  }

  /**
   * Scrapes a gallery card resolved by permalink proximity: the card's
   * artwork sourced to its own opus permalink and tagged with the space
   * owner as artist (the listing card carries no author markup - the artist
   * comes from the space page's uid + title, see artistForGallery).
   */
  private scrapeGalleryCard(card: Element): ScrapeResult {
    const result = new ScrapeResult(this.name);
    const document = card.ownerDocument;
    const id = opusIdFromCard(card);
    if (!document || !id) {
      return result;
    }
    const source = "https://www.bilibili.com/opus/" + id;
    const artist = artistForGallery(document);

    for (const contentUrl of contentUrlsFromScope(card, document.location.href)) {
      const post = new ScrapedPost();
      post.pageUrl = source;
      post.contentUrl = contentUrl;
      post.contentType = guessContentType(contentUrl);
      post.sources = [source];
      post.tags = artist ? [artist] : [];
      post.uploadMode = "content";
      post.referrer = "https://www.bilibili.com/";
      result.tryAddPost(post);
    }
    return result;
  }
}

/**
 * The opus id of a gallery card: the card's own /opus/ permalink (the card
 * element itself when it is the anchor, else its first /opus/ descendant).
 */
function opusIdFromCard(card: Element): string | undefined {
  if (card.matches("a[href]")) {
    const id = opusIdFromHref(card.getAttribute("href"));
    if (id) {
      return id;
    }
  }
  for (const a of Array.from(card.querySelectorAll<HTMLAnchorElement>("a[href]"))) {
    const id = opusIdFromHref(a.getAttribute("href"));
    if (id) {
      return id;
    }
  }
  return undefined;
}

/**
 * The innermost ancestor of the target that carries BOTH an /opus/ permalink
 * and content artwork - the gallery card. The innermost-first walk keeps the
 * listing's grid container (which carries every card's permalinks and images
 * at once) out of the resolution; the .opus-card class is only a fallback for
 * card shapes without a reachable permalink ancestor.
 */
function galleryCardFrom(target: Element): Element | null {
  const baseUrl = target.ownerDocument?.location?.href ?? "https://space.bilibili.com/";
  let node: Element | null = target;
  while (node) {
    node = node.parentElement;
    if (!node || node.tagName === "BODY") {
      break;
    }
    if (opusIdFromCard(node) && hasContentImage(node, baseUrl)) {
      return node;
    }
  }
  return target.closest(".opus-card");
}

function hasContentImage(el: Element, baseUrl: string): boolean {
  return Array.from(el.querySelectorAll("img")).some((img) =>
    imgUrlCandidates(img).some((candidate) => isBiliContentUrl(candidate, baseUrl)),
  );
}
