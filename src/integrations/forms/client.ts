import { google, forms_v1 } from "googleapis";
import { logger } from "../../utils/logger.js";
import { ok, err, type Result } from "../../utils/result.js";

const tags = { integration: "forms" };

export function createFormsClient() {
  const auth = new google.auth.GoogleAuth({
    scopes: [
      "https://www.googleapis.com/auth/forms.body.readonly",
      "https://www.googleapis.com/auth/forms.responses.readonly",
    ],
  });

  const formsApi = google.forms({ version: "v1", auth });

  const getForm = async (formId: string): Promise<forms_v1.Schema$Form> => {
    logger.info({ ...tags, formId }, "Fetching form metadata");
    const response = await formsApi.forms.get({ formId });
    const form = response.data;
    logger.info(
      { ...tags, formId, title: form.info?.title, itemCount: form.items?.length ?? 0, settings: form.settings, publishSettings: form.publishSettings },
      "Received form metadata",
    );
    logger.debug(
      { ...tags, formId, rawSettings: JSON.stringify(form.settings), rawPublishSettings: JSON.stringify(form.publishSettings) },
      "Raw form settings",
    );
    return form;
  };

  const isFormClosed = (form: forms_v1.Schema$Form): boolean => {
    const accepting = form.publishSettings?.publishState?.isAcceptingResponses;
    const closed = accepting === false;
    logger.info(
      { ...tags, formId: form.formId, isAcceptingResponses: accepting, closed, publishSettings: form.publishSettings, formKeys: Object.keys(form) },
      "Checked form closed state",
    );
    return closed;
  };

  const listResponses = async (formId: string, isFormClosed: boolean): Promise<Result<forms_v1.Schema$FormResponse[]>> => {
    if (!isFormClosed) {
      logger.warn({ ...tags, formId }, "Refusing to fetch responses: form is still accepting responses");
      return err("Form is still accepting responses - close it before fetching");
    }

    logger.info({ ...tags, formId }, "Fetching form responses");
    const response = await formsApi.forms.responses.list({ formId });
    const responses = response.data.responses ?? [];
    logger.info({ ...tags, formId, responseCount: responses.length }, "Fetched responses");
    return ok(responses);
  };

  return { getForm, isFormClosed, listResponses };
}
