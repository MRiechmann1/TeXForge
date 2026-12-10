"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { ChevronLeft, ChevronRight, Search, ZoomIn, ZoomOut } from "lucide-react";

function FitWidthIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M2 3v10" />
      <path d="M14 3v10" />
      <path d="M4.5 8h7" />
      <path d="M6.5 6L4.5 8l2 2" />
      <path d="M9.5 6l2 2-2 2" />
    </svg>
  );
}

function FitPageIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M2.5 5.5V3.5a1 1 0 0 1 1-1h2" />
      <path d="M13.5 5.5V3.5a1 1 0 0 0-1-1h-2" />
      <path d="M2.5 10.5v2a1 1 0 0 0 1 1h2" />
      <path d="M13.5 10.5v2a1 1 0 0 1-1 1h-2" />
      <rect x="5.25" y="4.5" width="5.5" height="7" rx="0.8" />
    </svg>
  );
}

import { PDF_PREVIEW_STATE_STORAGE_KEY } from "@/features/workspace/workspace-persistence";

type PdfJsModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PdfTextLayer = InstanceType<PdfJsModule["TextLayer"]>;
type PdfLoadingTask = ReturnType<PdfJsModule["getDocument"]>;

type PdfDocumentViewerProps = {
  clearPreviewJumpTarget: () => void;
  documentId: string;
  missingLabel: string;
  onPreviewClick: (location: { page: number; x: number; y: number }) => Promise<boolean>;
  previewJumpTarget: {
    h: number | null;
    height: number | null;
    page: number;
    width: number | null;
    x: number;
    y: number;
  } | null;
  pdfUrl: string;
};

type ViewerState =
  | { kind: "loading" }
  | { kind: "compact"; message: string }
  | { kind: "missing"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; pageCount: number };

type FitMode = "fit-page" | "fit-width" | "custom";

type SearchIndexEntry = {
  pageNumber: number;
  preview: string;
  text: string;
};

type SearchResult = {
  count: number;
  pageNumber: number;
  preview: string;
};

const MIN_ZOOM = 0.45;
const MAX_ZOOM = 2.6;
const MIN_RENDER_PIXEL_RATIO = 2;
const MIN_RENDER_VIEWPORT_HEIGHT = 220;
const MIN_RENDER_VIEWPORT_WIDTH = 260;
const RESIZE_CHANGE_THRESHOLD = 2;
const ZOOM_STEP = 0.15;

type StoredPreviewState = {
  currentPage: number;
  fitMode: FitMode;
  searchQuery: string;
  zoomLevel: number;
};

function isPdfCancellationError(error: unknown) {
  if (typeof error !== "object" || error === null) {
    return false;
  }

  if ("name" in error && error.name === "RenderingCancelledException") {
    return true;
  }

  if ("type" in error && error.type === "cancelation") {
    return true;
  }

  if ("message" in error && typeof error.message === "string") {
    return error.message.toLowerCase().includes("cancel");
  }

  return false;
}

function clampZoom(value: number) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(value.toFixed(2))));
}

function hasActiveTextSelection() {
  if (typeof window === "undefined") {
    return false;
  }

  const selection = window.getSelection();
  return !!selection && selection.toString().trim().length > 0;
}

function extractSearchablePageText(items: ReadonlyArray<unknown>) {
  const parts: string[] = [];

  for (const rawItem of items) {
    if (typeof rawItem !== "object" || rawItem === null || !("str" in rawItem)) {
      continue;
    }

    const item = rawItem as { hasEOL?: boolean; str?: unknown };

    if (typeof item.str !== "string") {
      continue;
    }

    parts.push(item.str);

    if (item.hasEOL) {
      parts.push(" ");
    }
  }

  return parts.join("").replace(/\s+/g, " ").trim();
}

function normalizeSearchQuery(value: string) {
  return value.trim().toLowerCase();
}

function countOccurrences(haystack: string, needle: string) {
  if (!needle) {
    return 0;
  }

  let count = 0;
  let offset = 0;

  while (offset < haystack.length) {
    const index = haystack.indexOf(needle, offset);

    if (index === -1) {
      break;
    }

    count += 1;
    offset = index + needle.length;
  }

  return count;
}

function readStoredPreviewState(documentId: string): StoredPreviewState | null {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const rawValue = window.localStorage.getItem(PDF_PREVIEW_STATE_STORAGE_KEY);

    if (!rawValue) {
      return null;
    }

    const parsedValue = JSON.parse(rawValue) as unknown;

    if (typeof parsedValue !== "object" || parsedValue === null) {
      return null;
    }

    const entry = (parsedValue as Record<string, unknown>)[documentId];

    if (typeof entry !== "object" || entry === null) {
      return null;
    }

    const currentPage =
      typeof (entry as Record<string, unknown>).currentPage === "number"
        ? Math.max(1, Math.floor((entry as Record<string, unknown>).currentPage as number))
        : 1;
    const fitMode = (entry as Record<string, unknown>).fitMode;
    const searchQuery = (entry as Record<string, unknown>).searchQuery;
    const zoomLevel = (entry as Record<string, unknown>).zoomLevel;

    return {
      currentPage,
      fitMode:
        fitMode === "fit-page" || fitMode === "fit-width" || fitMode === "custom"
          ? fitMode
          : "fit-width",
      searchQuery: typeof searchQuery === "string" ? searchQuery : "",
      zoomLevel:
        typeof zoomLevel === "number" ? clampZoom(zoomLevel) : 1,
    };
  } catch {
    return null;
  }
}

function writeStoredPreviewState(
  documentId: string,
  value: StoredPreviewState
) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    const rawValue = window.localStorage.getItem(PDF_PREVIEW_STATE_STORAGE_KEY);
    const parsedValue =
      rawValue && rawValue.trim().length > 0
        ? (JSON.parse(rawValue) as unknown)
        : {};
    const nextValue =
      typeof parsedValue === "object" && parsedValue !== null
        ? (parsedValue as Record<string, unknown>)
        : {};

    nextValue[documentId] = value;
    window.localStorage.setItem(
      PDF_PREVIEW_STATE_STORAGE_KEY,
      JSON.stringify(nextValue)
    );
  } catch {}
}

export default function PdfDocumentViewer({
  clearPreviewJumpTarget,
  documentId,
  missingLabel,
  onPreviewClick,
  previewJumpTarget,
  pdfUrl,
}: PdfDocumentViewerProps) {
  const initialPreviewState = useMemo(
    () =>
      readStoredPreviewState(documentId) ?? {
        currentPage: 1,
        fitMode: "fit-width" as FitMode,
        searchQuery: "",
        zoomLevel: 1,
      },
    [documentId]
  );
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const resizeFrameRef = useRef<number | null>(null);
  const currentPageRef = useRef(initialPreviewState.currentPage);
  const onPreviewClickRef = useRef(onPreviewClick);
  const pageMetricsRef = useRef<
    Map<
      number,
      {
        canvas: HTMLCanvasElement;
        shell: HTMLElement;
        viewport: {
          convertToPdfPoint: (x: number, y: number) => number[];
          convertToViewportPoint: (x: number, y: number) => number[];
          viewBox: number[];
        };
      }
    >
  >(new Map());
  const [viewportSize, setViewportSize] = useState({ height: 0, width: 0 });
  const [viewerState, setViewerState] = useState<ViewerState>({
    kind: "loading",
  });
  const [fitMode, setFitMode] = useState<FitMode>(initialPreviewState.fitMode);
  const [zoomLevel, setZoomLevel] = useState(initialPreviewState.zoomLevel);
  const [renderedScale, setRenderedScale] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState(initialPreviewState.currentPage);
  const [pageInput, setPageInput] = useState(String(initialPreviewState.currentPage));
  const [searchQuery, setSearchQuery] = useState(initialPreviewState.searchQuery);
  const [searchIndex, setSearchIndex] = useState<SearchIndexEntry[]>([]);
  const [activeSearchIndex, setActiveSearchIndex] = useState(0);
  const [renderCycle, setRenderCycle] = useState(0);

  const normalizedSearchQuery = useMemo(
    () => normalizeSearchQuery(searchQuery),
    [searchQuery]
  );
  const searchResults = useMemo<SearchResult[]>(
    () =>
      normalizedSearchQuery
        ? searchIndex
            .map((entry) => ({
              count: countOccurrences(entry.text, normalizedSearchQuery),
              pageNumber: entry.pageNumber,
              preview: entry.preview,
            }))
            .filter((entry) => entry.count > 0)
        : [],
    [normalizedSearchQuery, searchIndex]
  );
  const resolvedSearchIndex =
    searchResults.length > 0
      ? Math.min(activeSearchIndex, searchResults.length - 1)
      : 0;
  const activeSearchResult =
    searchResults.length > 0 ? searchResults[resolvedSearchIndex] : null;
  const hadReadyDocumentRef = useRef(false);
  const hasMeasuredViewport =
    viewportSize.width > 0 && viewportSize.height > 0;
  const isViewportTooSmall =
    hasMeasuredViewport &&
    (viewportSize.width < MIN_RENDER_VIEWPORT_WIDTH ||
      viewportSize.height < MIN_RENDER_VIEWPORT_HEIGHT);
  const effectiveRenderHeight = fitMode === "fit-page" ? viewportSize.height : 0;
  const lastIndexedPdfUrlRef = useRef<string | null>(null);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  useEffect(() => {
    onPreviewClickRef.current = onPreviewClick;
  }, [onPreviewClick]);

  useEffect(() => {
    hadReadyDocumentRef.current = viewerState.kind === "ready";
  }, [viewerState.kind]);

  useEffect(() => {
    writeStoredPreviewState(documentId, {
      currentPage,
      fitMode,
      searchQuery,
      zoomLevel,
    });
  }, [currentPage, documentId, fitMode, searchQuery, zoomLevel]);

  useEffect(() => {
    const viewport = scrollRef.current;

    if (!viewport) {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const nextBox = entries[0]?.contentRect;

      if (!nextBox) {
        return;
      }

      const nextViewportSize = {
        height: Math.max(0, Math.floor(nextBox.height)),
        width: Math.max(0, Math.floor(nextBox.width)),
      };

      if (resizeFrameRef.current !== null) {
        window.cancelAnimationFrame(resizeFrameRef.current);
      }

      resizeFrameRef.current = window.requestAnimationFrame(() => {
        setViewportSize((currentValue) => {
          if (
            Math.abs(currentValue.width - nextViewportSize.width) <
              RESIZE_CHANGE_THRESHOLD &&
            Math.abs(currentValue.height - nextViewportSize.height) <
              RESIZE_CHANGE_THRESHOLD
          ) {
            return currentValue;
          }

          return nextViewportSize;
        });
        resizeFrameRef.current = null;
      });
    });

    observer.observe(viewport);
    const nextRect = viewport.getBoundingClientRect();
    setViewportSize({
      height: Math.max(0, Math.floor(nextRect.height)),
      width: Math.max(0, Math.floor(nextRect.width)),
    });

    return () => {
      observer.disconnect();
      if (resizeFrameRef.current !== null) {
        window.cancelAnimationFrame(resizeFrameRef.current);
        resizeFrameRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const viewport = scrollRef.current;

    if (!viewport) {
      return;
    }

    const activeViewport = viewport;

    function syncCurrentPage() {
      const pageElements = Array.from(
        activeViewport.querySelectorAll<HTMLElement>("[data-page-number]")
      );

      if (pageElements.length === 0) {
        return;
      }

      const viewportCenter =
        activeViewport.scrollTop + activeViewport.clientHeight / 2;
      let nearestPage = currentPageRef.current;
      let nearestDistance = Number.POSITIVE_INFINITY;

      pageElements.forEach((element) => {
        const pageNumber = Number(element.dataset.pageNumber ?? "0");
        const elementCenter = element.offsetTop + element.offsetHeight / 2;
        const distance = Math.abs(elementCenter - viewportCenter);

        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestPage = pageNumber;
        }
      });

      setCurrentPage((previousPage) => {
        if (previousPage === nearestPage) {
          return previousPage;
        }

        return nearestPage;
      });
      setPageInput((previousInput) => {
        const nextInput = String(nearestPage);
        return previousInput === nextInput ? previousInput : nextInput;
      });
    }

    syncCurrentPage();
    activeViewport.addEventListener("scroll", syncCurrentPage, { passive: true });

    return () => activeViewport.removeEventListener("scroll", syncCurrentPage);
  }, [viewerState.kind]);

  useEffect(() => {
    const host = hostRef.current;

    if (!host) {
      return;
    }

    host.querySelectorAll<HTMLElement>("[data-page-number]").forEach((element) => {
      const pageNumber = Number(element.dataset.pageNumber ?? "0");
      const canvas = element.querySelector<HTMLCanvasElement>("canvas");
      const isActivePage = pageNumber === currentPage;
      const isActiveMatchPage = activeSearchResult?.pageNumber === pageNumber;

      element.className = `relative mx-auto mb-5 flex w-fit flex-col items-center gap-2 last:mb-0 ${
        isActivePage ? "scale-[1.01]" : ""
      }`;

      if (canvas) {
        canvas.className = `block rounded-none border bg-white shadow-[0_18px_42px_rgba(5,8,12,0.16)] ${
          isActiveMatchPage
            ? "border-[rgba(231,145,58,0.56)] shadow-[0_22px_54px_rgba(231,145,58,0.18)]"
            : isActivePage
              ? "border-[rgba(231,145,58,0.28)]"
              : "border-[rgba(16,20,27,0.12)]"
        }`;
      }
    });
  }, [activeSearchResult, currentPage, searchResults]);

  useEffect(() => {
    if (!previewJumpTarget) {
      return;
    }

    const viewport = scrollRef.current;
    const pageMetrics = pageMetricsRef.current.get(previewJumpTarget.page);

    if (!viewport || !pageMetrics) {
      return;
    }

    const pageTop = pageMetrics.viewport.viewBox[3];
    const boxLeftPdf = previewJumpTarget.h ?? previewJumpTarget.x;
    const boxWidthPdf = previewJumpTarget.width ?? 0;
    const boxHeightPdf = previewJumpTarget.height ?? 12;
    const pdfBottom = pageTop - previewJumpTarget.y;
    const pdfTop = pageTop - (previewJumpTarget.y - boxHeightPdf);
    const [left, top] = pageMetrics.viewport.convertToViewportPoint(
      boxLeftPdf,
      pdfTop
    );
    const [right, bottom] = pageMetrics.viewport.convertToViewportPoint(
      boxLeftPdf + boxWidthPdf,
      pdfBottom
    );
    const existingMarker =
      pageMetrics.shell.querySelector<HTMLElement>("[data-sync-marker]");

    if (existingMarker) {
      existingMarker.remove();
    }

    const marker = document.createElement("div");
    marker.dataset.syncMarker = "true";
    const markerLeft = Math.min(left, right);
    const markerTop = Math.min(top, bottom);
    const markerWidth = Math.max(18, Math.abs(right - left) || 80);
    const markerHeight = Math.max(10, Math.abs(bottom - top) || 16);
    const boundedLeft = Math.max(
      0,
      Math.min(markerLeft, pageMetrics.canvas.clientWidth - markerWidth)
    );
    const boundedTop = Math.max(
      0,
      Math.min(markerTop, pageMetrics.canvas.clientHeight - markerHeight)
    );

    marker.className =
      "pointer-events-none absolute rounded-[3px] border border-[rgba(91,140,214,0.58)] bg-[rgba(91,140,214,0.16)] shadow-[0_0_0_1px_rgba(255,255,255,0.2)]";
    marker.style.left = `${boundedLeft}px`;
    marker.style.top = `${boundedTop}px`;
    marker.style.width = `${markerWidth}px`;
    marker.style.height = `${markerHeight}px`;
    pageMetrics.shell.append(marker);

    viewport.scrollTo({
      behavior: "smooth",
      top: Math.max(0, pageMetrics.shell.offsetTop + boundedTop - viewport.clientHeight * 0.35),
    });
    setCurrentPage(previewJumpTarget.page);
    setPageInput(String(previewJumpTarget.page));

    const timeoutId = window.setTimeout(() => {
      marker.remove();
      clearPreviewJumpTarget();
    }, 2200);

    return () => {
      window.clearTimeout(timeoutId);
      marker.remove();
    };
  }, [clearPreviewJumpTarget, previewJumpTarget, renderCycle]);

  useEffect(() => {
    const host = hostRef.current;
    const pageMetrics = pageMetricsRef.current;

    if (!host || !hasMeasuredViewport) {
      return;
    }

    if (isViewportTooSmall) {
      pageMetrics.clear();
      host.innerHTML = "";
      queueMicrotask(() => {
        setSearchIndex([]);
        setViewerState({
          kind: "compact",
          message: "Expand the preview panel to continue rendering the PDF.",
        });
      });
      return;
    }

    let disposed = false;
    let loadingTask: PdfLoadingTask | null = null;
    const renderTasks: Array<{ cancel: () => void; promise: Promise<unknown> }> = [];
    const textLayerTasks: PdfTextLayer[] = [];

    pageMetricsRef.current.clear();

    if (!hadReadyDocumentRef.current) {
      host.innerHTML = "";
      queueMicrotask(() => {
        if (!disposed) {
          setViewerState({ kind: "loading" });
        }
      });
    }

    if (lastIndexedPdfUrlRef.current !== pdfUrl) {
      lastIndexedPdfUrlRef.current = pdfUrl;
      queueMicrotask(() => {
        if (!disposed) {
          setSearchIndex([]);
        }
      });
    }

    void (async () => {
      try {
        const pdfjs = (await import("pdfjs-dist/legacy/build/pdf.mjs")) as PdfJsModule;

        if (disposed) {
          return;
        }

        if (!pdfjs.GlobalWorkerOptions.workerSrc) {
          pdfjs.GlobalWorkerOptions.workerSrc = new URL(
            "pdfjs-dist/legacy/build/pdf.worker.min.mjs",
            import.meta.url
          ).toString();
        }

        const response = await fetch(pdfUrl, { cache: "no-store" });

        if (disposed) {
          return;
        }

        if (response.status === 404) {
          setViewerState({ kind: "missing", message: missingLabel });
          return;
        }

        if (!response.ok) {
          setViewerState({
            kind: "error",
            message: `Preview failed to load (${response.status}).`,
          });
          return;
        }

        const documentBytes = await response.arrayBuffer();

        if (disposed) {
          return;
        }

        loadingTask = pdfjs.getDocument({
          data: documentBytes,
        });

        const pdfDocument = await loadingTask.promise;

        if (disposed) {
          pdfDocument.cleanup();
          return;
        }

        const nextPageCount = pdfDocument.numPages;
        const nextSearchIndex: SearchIndexEntry[] = [];
        setViewerState({ kind: "ready", pageCount: nextPageCount });

        const availableWidth = Math.max(180, viewportSize.width - 48);
        const availableHeight = Math.max(
          180,
          (effectiveRenderHeight || 600) - 88
        );

        for (let pageNumber = 1; pageNumber <= nextPageCount; pageNumber += 1) {
          const page = await pdfDocument.getPage(pageNumber);

          if (disposed) {
            break;
          }

          const textContent = await page.getTextContent();
          const pageText = extractSearchablePageText(textContent.items);

          nextSearchIndex.push({
            pageNumber,
            preview: pageText.slice(0, 180) || `Page ${pageNumber}`,
            text: pageText.toLowerCase(),
          });

          const baseViewport = page.getViewport({ scale: 1 });
          const fittedScale =
            fitMode === "fit-page"
              ? Math.min(
                  availableWidth / baseViewport.width,
                  availableHeight / baseViewport.height
                )
              : availableWidth / baseViewport.width;
          const scale =
            fitMode === "custom" ? zoomLevel : clampZoom(fittedScale);
          if (pageNumber === 1) {
            setRenderedScale(scale);
          }
          const viewport = page.getViewport({ scale });
          const outputScale = Math.max(
            MIN_RENDER_PIXEL_RATIO,
            window.devicePixelRatio || 1
          );

          const pageShell = document.createElement("article");
          pageShell.dataset.pageNumber = String(pageNumber);
          pageShell.className =
            "relative mx-auto mb-5 flex w-fit flex-col items-center gap-2 last:mb-0";

          const canvas = document.createElement("canvas");
          canvas.className =
            "block rounded-none border border-[rgba(255,255,255,0.08)] bg-white shadow-[0_14px_34px_rgba(0,0,0,0.45)]";
          canvas.width = Math.ceil(viewport.width * outputScale);
          canvas.height = Math.ceil(viewport.height * outputScale);
          canvas.style.width = `${viewport.width}px`;
          canvas.style.height = `${viewport.height}px`;

          const textLayer = document.createElement("div");
          textLayer.className = "tf-pdf-text-layer";
          textLayer.style.width = `${viewport.width}px`;
          textLayer.style.height = `${viewport.height}px`;
          textLayer.style.setProperty("--scale-factor", String(viewport.scale));
          textLayer.style.setProperty("--total-scale-factor", String(viewport.scale));

          const canvasContext = canvas.getContext("2d");

          if (!canvasContext) {
            continue;
          }

          pageShell.classList.add("relative");

          const renderTask = page.render({
            canvas,
            canvasContext,
            transform:
              outputScale === 1 ? undefined : [outputScale, 0, 0, outputScale, 0, 0],
            viewport,
          });

          renderTasks.push(renderTask);
          await renderTask.promise;

          if (disposed) {
            break;
          }

          const textLayerTask = new pdfjs.TextLayer({
            container: textLayer,
            textContentSource: textContent,
            viewport,
          });
          textLayerTasks.push(textLayerTask);
          await textLayerTask.render();

          if (disposed) {
            break;
          }

          pageShell.append(canvas);
          pageShell.append(textLayer);
          pageMetricsRef.current.set(pageNumber, {
            canvas,
            shell: pageShell,
            viewport,
          });
          host.append(pageShell);
        }

        if (!disposed && host.childElementCount === 0) {
          setViewerState({
            kind: "error",
            message: "PDF rendering finished without any visible pages.",
          });
        }

        if (!disposed) {
          setSearchIndex(nextSearchIndex);
          setRenderCycle((value) => value + 1);

          const viewport = scrollRef.current;
          const nextPageNumber = Math.min(
            Math.max(1, currentPageRef.current),
            nextPageCount
          );
          const pageElement = viewport?.querySelector<HTMLElement>(
            `[data-page-number="${nextPageNumber}"]`
          );

          if (viewport && pageElement) {
            viewport.scrollTo({
              behavior: "auto",
              top: Math.max(0, pageElement.offsetTop - 18),
            });
          }
        }

        pdfDocument.cleanup();
      } catch (error) {
        if (disposed || isPdfCancellationError(error)) {
          return;
        }

        setViewerState({
          kind: "error",
          message:
            error instanceof Error && error.message.trim().length > 0
              ? error.message
              : "Preview rendering failed.",
        });
      }
    })();

    return () => {
      disposed = true;
      renderTasks.forEach((task) => task.cancel());
      textLayerTasks.forEach((task) => task.cancel());
      void loadingTask?.destroy();
      pageMetrics.clear();
      host.innerHTML = "";
    };
  }, [
    effectiveRenderHeight,
    fitMode,
    hasMeasuredViewport,
    isViewportTooSmall,
    missingLabel,
    pdfUrl,
    viewportSize.width,
    zoomLevel,
  ]);

  function jumpToPage(pageNumber: number) {
    const viewport = scrollRef.current;

    if (!viewport) {
      return;
    }

    const nextPageNumber =
      viewerState.kind === "ready"
        ? Math.min(Math.max(1, pageNumber), viewerState.pageCount)
        : Math.max(1, pageNumber);
    const pageElement = viewport.querySelector<HTMLElement>(
      `[data-page-number="${nextPageNumber}"]`
    );

    if (!pageElement) {
      return;
    }

    viewport.scrollTo({
      behavior: "smooth",
      top: Math.max(0, pageElement.offsetTop - 18),
    });
    setCurrentPage(nextPageNumber);
    setPageInput(String(nextPageNumber));
  }

  function changeZoom(nextZoom: number) {
    setFitMode("custom");
    setZoomLevel(clampZoom(nextZoom));
  }

  function moveSearch(direction: -1 | 1) {
    if (searchResults.length === 0) {
      return;
    }

    const nextIndex =
      (resolvedSearchIndex + direction + searchResults.length) %
      searchResults.length;
    const nextResult = searchResults[nextIndex];
    setActiveSearchIndex(nextIndex);
    jumpToPage(nextResult.pageNumber);
  }

  function handleHostPreviewJump(
    event: ReactMouseEvent<HTMLDivElement>,
    options?: { ignoreSelection?: boolean }
  ) {
    if (!options?.ignoreSelection && hasActiveTextSelection()) {
      return;
    }

    const targetElement =
      event.target instanceof Element ? event.target : null;
    const pageShell = targetElement?.closest<HTMLElement>("[data-page-number]");
    let pageNumber = Number(pageShell?.dataset.pageNumber ?? "0");
    let metrics = pageMetricsRef.current.get(pageNumber);

    if (!metrics) {
      for (const [candidatePage, candidateMetrics] of pageMetricsRef.current.entries()) {
        const rect = candidateMetrics.canvas.getBoundingClientRect();

        if (
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom
        ) {
          pageNumber = candidatePage;
          metrics = candidateMetrics;
          break;
        }
      }
    }

    if (!metrics) {
      return;
    }

    const bounds = metrics.canvas.getBoundingClientRect();
    const viewportX = event.clientX - bounds.left;
    const viewportY = event.clientY - bounds.top;

    if (
      viewportX < 0 ||
      viewportY < 0 ||
      viewportX > bounds.width ||
      viewportY > bounds.height
    ) {
      return;
    }

    const [pdfX, pdfY] = metrics.viewport.convertToPdfPoint(viewportX, viewportY);
    const synctexY = metrics.viewport.viewBox[3] - pdfY;

    if (options?.ignoreSelection) {
      window.getSelection()?.removeAllRanges();
    }

    void onPreviewClickRef.current({
      page: pageNumber,
      x: pdfX,
      y: synctexY,
    });
  }

  const effectiveZoom =
    fitMode === "custom" ? zoomLevel : (renderedScale ?? zoomLevel);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#161b24]">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-[var(--tf-border)] bg-[rgba(14,18,25,0.92)] px-2 py-1.5">
        <div className="flex items-center gap-0.5 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.78)] px-1 py-0.5">
          <button
            type="button"
            onClick={() => jumpToPage(currentPage - 1)}
            disabled={viewerState.kind !== "ready" || currentPage <= 1}
            className="rounded-md px-1.5 py-1 text-[var(--tf-text-soft)] transition hover:bg-white/[0.06] hover:text-[var(--tf-text)] disabled:cursor-default disabled:opacity-35"
            title="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <input
            value={pageInput}
            onChange={(event) => setPageInput(event.target.value)}
            onBlur={() => jumpToPage(Number(pageInput) || currentPage)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                jumpToPage(Number(pageInput) || currentPage);
              }
            }}
            aria-label="Current page"
            className="w-10 rounded-md border border-[var(--tf-border)] bg-[rgba(20,25,35,0.9)] px-1.5 py-0.5 text-center text-xs text-[var(--tf-text)] outline-none focus:border-[var(--tf-border-strong)]"
          />
          <span className="px-1 text-[11px] text-[var(--tf-text-muted)]">
            / {viewerState.kind === "ready" ? viewerState.pageCount : "0"}
          </span>
          <button
            type="button"
            onClick={() => jumpToPage(currentPage + 1)}
            disabled={
              viewerState.kind !== "ready" ||
              (viewerState.kind === "ready" && currentPage >= viewerState.pageCount)
            }
            className="rounded-md px-1.5 py-1 text-[var(--tf-text-soft)] transition hover:bg-white/[0.06] hover:text-[var(--tf-text)] disabled:cursor-default disabled:opacity-35"
            title="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.78)] px-1 py-0.5">
          <button
            type="button"
            onClick={() => changeZoom(effectiveZoom - ZOOM_STEP)}
            className="rounded-md px-1.5 py-1 text-[var(--tf-text-soft)] transition hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-11 text-center text-[11px] font-medium tabular-nums text-[var(--tf-text)]">
            {Math.round(effectiveZoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => changeZoom(effectiveZoom + ZOOM_STEP)}
            className="rounded-md px-1.5 py-1 text-[var(--tf-text-soft)] transition hover:bg-white/[0.06] hover:text-[var(--tf-text)]"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5 rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.78)] p-0.5">
          <button
            type="button"
            onClick={() => setFitMode("fit-width")}
            title="Fit width"
            aria-label="Fit width"
            aria-pressed={fitMode === "fit-width"}
            className={`rounded-md p-1.5 transition ${
              fitMode === "fit-width"
                ? "bg-[rgba(231,145,58,0.16)] text-[#f3bf80]"
                : "text-[var(--tf-text-muted)] hover:bg-white/[0.05] hover:text-[var(--tf-text)]"
            }`}
          >
            <FitWidthIcon className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFitMode("fit-page")}
            title="Fit page"
            aria-label="Fit page"
            aria-pressed={fitMode === "fit-page"}
            className={`rounded-md p-1.5 transition ${
              fitMode === "fit-page"
                ? "bg-[rgba(231,145,58,0.16)] text-[#f3bf80]"
                : "text-[var(--tf-text-muted)] hover:bg-white/[0.05] hover:text-[var(--tf-text)]"
            }`}
          >
            <FitPageIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        <div
          title="Jump to source: Double-click or Ctrl/Cmd + click on PDF"
          className="ml-auto hidden shrink-0 whitespace-nowrap rounded-lg border border-[var(--tf-border)] bg-[rgba(9,12,18,0.55)] px-2 py-1 text-[9px] font-medium uppercase tracking-[0.12em] text-[var(--tf-text-muted)] xl:block"
        >
          Double-click → Source
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5 border-b border-[var(--tf-border)] bg-[rgba(11,15,21,0.88)] px-2.5 py-1.5">
        <Search className="h-3.5 w-3.5 shrink-0 text-[var(--tf-text-muted)]" />
        <input
          value={searchQuery}
          onChange={(event) => {
            setSearchQuery(event.target.value);
            setActiveSearchIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && searchResults.length > 0) {
              event.preventDefault();
              moveSearch(event.shiftKey ? -1 : 1);
            }
          }}
          placeholder="Search PDF..."
          className="min-w-0 flex-1 bg-transparent px-1 text-xs text-[var(--tf-text)] outline-none placeholder:text-[var(--tf-text-muted)]"
        />
        <span className="shrink-0 text-[10px] uppercase tracking-[0.14em] text-[var(--tf-text-muted)]">
          {searchResults.length > 0
            ? `${resolvedSearchIndex + 1}/${searchResults.length}`
            : normalizedSearchQuery
              ? "0 matches"
              : ""}
        </span>
        <button
          type="button"
          onClick={() => moveSearch(-1)}
          disabled={searchResults.length === 0}
          className="rounded-md px-1.5 py-0.5 text-[var(--tf-text-soft)] transition hover:bg-white/[0.06] hover:text-[var(--tf-text)] disabled:cursor-default disabled:opacity-35"
          title="Previous match"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => moveSearch(1)}
          disabled={searchResults.length === 0}
          className="rounded-md px-1.5 py-0.5 text-[var(--tf-text-soft)] transition hover:bg-white/[0.06] hover:text-[var(--tf-text)] disabled:cursor-default disabled:opacity-35"
          title="Next match"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {activeSearchResult ? (
        <div className="shrink-0 border-b border-[var(--tf-border)] bg-[rgba(17,22,31,0.92)] px-3 py-1.5 text-xs text-[var(--tf-text-soft)]">
          <span className="font-medium text-[#f3bf80]">
            Page {activeSearchResult.pageNumber}
          </span>{" "}
          {activeSearchResult.preview}
        </div>
      ) : null}

      <div
        ref={scrollRef}
        className="relative min-h-0 flex-1 overflow-y-scroll overflow-x-auto bg-[#161b24] p-4"
        style={{ scrollbarGutter: "stable both-edges" }}
      >
        <div
          ref={hostRef}
          className="min-h-full"
          onClick={(event) => {
            if (!event.metaKey && !event.ctrlKey) {
              return;
            }

            handleHostPreviewJump(event);
          }}
          onDoubleClick={(event) => {
            handleHostPreviewJump(event, { ignoreSelection: true });
          }}
        />

        {viewerState.kind !== "ready" ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
            <div className="max-w-sm rounded-[20px] border border-[var(--tf-border-strong)] bg-[rgba(17,21,28,0.94)] px-6 py-5 text-center shadow-[0_24px_48px_rgba(0,0,0,0.4)]">
              <div className="text-[10px] uppercase tracking-[0.24em] text-[var(--tf-text-muted)]">
                {viewerState.kind === "loading"
                  ? "Loading preview"
                  : viewerState.kind === "compact"
                    ? "Preview too small"
                  : viewerState.kind === "missing"
                    ? "Preview unavailable"
                    : "Preview error"}
              </div>
              <div className="mt-3 text-sm leading-6 text-[var(--tf-text-soft)]">
                {viewerState.kind === "loading"
                  ? "Rendering the latest PDF output with PDF.js."
                  : viewerState.kind === "compact"
                    ? viewerState.message
                  : viewerState.message}
              </div>
            </div>
          </div>
        ) : null}

      </div>
    </div>
  );
}
