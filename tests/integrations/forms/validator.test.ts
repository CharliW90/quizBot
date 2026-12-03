import { describe, it, expect } from "vitest";
import { validateFormStructure } from "../../../src/integrations/forms/validator.js";
import type { forms_v1 } from "googleapis";

function textItem(
  questionId: string,
  title: string,
  opts?: { points?: number; paragraph?: boolean; required?: boolean },
): forms_v1.Schema$Item {
  return {
    itemId: questionId,
    title,
    questionItem: {
      question: {
        questionId,
        required: opts?.required,
        grading: opts?.points != null ? { pointValue: opts.points } : undefined,
        textQuestion: opts?.paragraph ? { paragraph: true } : {},
      },
    },
  };
}

function multipleChoiceItem(
  questionId: string,
  title: string,
  points: number,
): forms_v1.Schema$Item {
  return {
    itemId: questionId,
    title,
    questionItem: {
      question: {
        questionId,
        grading: { pointValue: points },
        choiceQuestion: { type: "RADIO" },
      },
    },
  };
}

const closedPublishSettings: forms_v1.Schema$PublishSettings = {
  publishState: { isAcceptingResponses: false },
};

describe("validateFormStructure", () => {
  it("returns ok for a valid closed form", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 1" },
      publishSettings: closedPublishSettings,
      items: [
        textItem("q1", "Team Name"),
        textItem("q2", "Question 1", { points: 2 }),
        textItem("q3", "Question 2", { points: 2 }),
      ],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(true);
  });

  it("returns error when form is still accepting responses", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 1" },
      publishSettings: { publishState: { isAcceptingResponses: true } },
      items: [
        textItem("q1", "Team Name"),
        textItem("q2", "Question 1", { points: 2 }),
      ],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("still accepting responses");
  });

  it("returns error when settings are absent", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 1" },
      items: [
        textItem("q1", "Team Name"),
        textItem("q2", "Question 1", { points: 2 }),
      ],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("still accepting responses");
  });

  it("returns ok when feedback question is present", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 6" },
      publishSettings: closedPublishSettings,
      items: [
        textItem("q1", "Team Name"),
        textItem("q2", "Question 1", { points: 2 }),
        textItem("q3", "Any feedback on the quiz?", { paragraph: true }),
      ],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(true);
  });

  it("returns ok for multiple choice questions", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 3" },
      publishSettings: closedPublishSettings,
      items: [textItem("q1", "Team Name"), multipleChoiceItem("q2", "Pick one", 2)],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(true);
  });

  it("treats undefined items as empty", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Empty" },
      publishSettings: closedPublishSettings,
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("no items");
  });

  it("skips non-question items in the scored questions loop", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 1" },
      publishSettings: closedPublishSettings,
      items: [
        textItem("q1", "Team Name"),
        { itemId: "divider", title: "Section Divider" },
        textItem("q2", "Question 1", { points: 2 }),
      ],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(true);
  });

  it("does not treat a paragraph question without 'feedback' in title as feedback", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 1" },
      publishSettings: closedPublishSettings,
      items: [
        textItem("q1", "Team Name"),
        textItem("q2", "Question 1", { points: 2 }),
        textItem("q3", "Any comments?", { paragraph: true }),
      ],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(true);
  });

  it("fails if form has no items", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Empty" },
      publishSettings: closedPublishSettings,
      items: [],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("no items");
  });

  it("fails if first item is not a question", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Bad" },
      publishSettings: closedPublishSettings,
      items: [{ itemId: "x", title: "Section Header" }],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("first item");
  });

  it("handles items with no title in the isFeedback check", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "Round 1" },
      publishSettings: closedPublishSettings,
      items: [
        textItem("q1", "Team Name"),
        {
          itemId: "q2",
          questionItem: {
            question: {
              questionId: "q2",
              grading: { pointValue: 2 },
              textQuestion: { paragraph: true },
            },
          },
        },
      ],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(true);
  });

  it("fails if there are no scored questions", () => {
    const form: forms_v1.Schema$Form = {
      formId: "f1",
      info: { title: "No scores" },
      publishSettings: closedPublishSettings,
      items: [textItem("q1", "Team Name"), textItem("q2", "Unscored question")],
    };

    const result = validateFormStructure(form);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("no scored questions");
  });
});
