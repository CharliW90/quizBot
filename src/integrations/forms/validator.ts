import type { forms_v1 } from "googleapis";
import type { Result } from "../../utils/result.js";
import { ok, err } from "../../utils/result.js";
import { logger } from "../../utils/logger.js";

const tags = { integration: "forms" };

export function validateFormStructure(form: forms_v1.Schema$Form): Result<true> {
  const accepting = form.publishSettings?.publishState?.isAcceptingResponses;
  if (accepting !== false) {
    logger.warn(
      { ...tags, formId: form.formId, isAcceptingResponses: accepting, publishSettings: form.publishSettings, formKeys: Object.keys(form) },
      "Form is still accepting responses",
    );
    return err("Form is still accepting responses - close it before fetching");
  }

  const items = form.items ?? [];

  if (items.length === 0) {
    logger.warn({ ...tags, formId: form.formId, itemCount: 0 }, "Form validation failed: form has no items");
    return err("Form has no items");
  }

  const firstQuestion = items[0]?.questionItem?.question;
  if (!firstQuestion?.questionId) {
    logger.warn(
      { ...tags, formId: form.formId, firstItemKeys: Object.keys(items[0]), questionItem: items[0].questionItem },
      "Form validation failed: first item is not a question",
    );
    return err("Cannot identify team name: first item is not a question");
  }

  let scoredCount = 0;
  for (let i = 1; i < items.length; i++) {
    const question = items[i].questionItem?.question;
    if (!question) continue;

    if (isFeedback(items[i])) continue;

    const pointValue = question.grading?.pointValue;
    if (pointValue != null && pointValue > 0) {
      scoredCount++;
    }
  }

  if (scoredCount === 0) {
    logger.warn({ ...tags, formId: form.formId, totalItems: items.length, scoredCount: 0, items }, "Form validation failed: no scored questions");
    return err("Form has no scored questions");
  }

  logger.info({ ...tags, formId: form.formId, totalItems: items.length, scoredCount }, "Form structure validated");
  return ok(true);
}

function isFeedback(item: forms_v1.Schema$Item): boolean {
  const question = item.questionItem?.question;
  const isParagraph = question?.textQuestion?.paragraph === true;
  const titleContainsFeedback = (item.title ?? "").toLowerCase().includes("feedback");
  return isParagraph && titleContainsFeedback;
}
