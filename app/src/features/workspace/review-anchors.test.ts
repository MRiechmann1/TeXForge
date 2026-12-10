import { describe, expect, test } from "vitest";

import {
  createReviewThreadAnchor,
  transformReviewThreadsForContentChanges,
} from "@/features/workspace/WorkspaceProvider";
import type { ReviewThread } from "@/features/workspace/workspace-core";

function createSampleThread(content: string): ReviewThread {
  const range = {
    endColumn: 21,
    endLine: 2,
    startColumn: 1,
    startLine: 2,
  };

  return {
    anchor: createReviewThreadAnchor(content, 2, range),
    author: "Reviewer",
    body: "Please clarify this sentence.",
    comments: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    id: "thread-1",
    line: 2,
    path: "main.tex",
    range,
    status: "open",
    title: "Clarify claim",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("review thread anchors across delete and undo", () => {
  test("preserves original anchor excerpt on text deletion and restores range on undo", () => {
    const initialContent = [
      "First intro line.",
      "Important claim here",
      "Closing paragraph.",
    ].join("\n");
    const thread = createSampleThread(initialContent);
    expect(thread.anchor?.excerpt).toBe("Important claim here");

    // Step 1: User selects and deletes the commented text on line 2
    const afterDeleteContent = [
      "First intro line.",
      "",
      "Closing paragraph.",
    ].join("\n");
    const afterDelete = transformReviewThreadsForContentChanges(
      [thread],
      "main.tex",
      afterDeleteContent,
      [
        {
          range: {
            endColumn: 21,
            endLineNumber: 2,
            startColumn: 1,
            startLineNumber: 2,
          },
          text: "",
        },
      ]
    );

    expect(afterDelete.threads).toHaveLength(1);
    expect(afterDelete.threads[0].anchor?.excerpt).toBe("Important claim here");

    // Step 2: User presses Ctrl+Z (Undo) restoring the deleted text
    const afterUndo = transformReviewThreadsForContentChanges(
      afterDelete.threads,
      "main.tex",
      initialContent,
      [
        {
          range: {
            endColumn: 1,
            endLineNumber: 2,
            startColumn: 1,
            startLineNumber: 2,
          },
          text: "Important claim here",
        },
      ]
    );

    expect(afterUndo.threads).toHaveLength(1);
    expect(afterUndo.threads[0].line).toBe(2);
    expect(afterUndo.threads[0].range).toEqual({
      endColumn: 21,
      endLine: 2,
      startColumn: 1,
      startLine: 2,
    });
    expect(afterUndo.threads[0].anchor?.excerpt).toBe("Important claim here");
  });
});
