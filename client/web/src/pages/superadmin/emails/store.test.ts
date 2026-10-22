import { beforeEach, describe, expect, it, vi } from "vitest";

import { useEmailsStore } from "./store";
import type {
  EmailTemplate,
  EmailTemplateResponse,
  EmailTemplateSummary,
  EmailTemplateVersion,
} from "./types";

const emailsApi = vi.hoisted(() => ({
  createEmailTemplate: vi.fn(),
  deleteEmailTemplate: vi.fn(),
  fetchEmailTemplate: vi.fn(),
  fetchEmailTemplates: vi.fn(),
  fetchEmailTemplateVersions: vi.fn(),
  saveEmailTemplate: vi.fn(),
  sendTestEmail: vi.fn(),
}));
vi.mock("./api", () => emailsApi);

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));

function makeTemplate(overrides: Partial<EmailTemplate> = {}): EmailTemplate {
  return {
    key: "decision_accepted",
    name: "Accepted",
    subject: "Welcome",
    html: "<p>saved</p>",
    from_name: "",
    reply_to: "",
    attach_qr: false,
    attachments: [],
    created_at: "2026-10-01T15:00:00Z",
    updated_at: "2026-10-01T15:00:00Z",
    ...overrides,
  };
}

function makeResponse(
  overrides: Partial<EmailTemplate> = {},
  rest: Partial<EmailTemplateResponse> = {},
): EmailTemplateResponse {
  return {
    template: makeTemplate(overrides),
    kind: "decision",
    description: "",
    customized: true,
    default: makeTemplate({ html: "<p>default</p>", subject: "Default" }),
    ...rest,
  };
}

function makeSummary(
  key: string,
  overrides: Partial<EmailTemplateSummary> = {},
): EmailTemplateSummary {
  return {
    key,
    name: key,
    kind: "decision",
    description: "",
    customized: false,
    updated_at: null,
    ...overrides,
  };
}

function makeVersion(subject: string): EmailTemplateVersion {
  return {
    id: `v-${subject}`,
    subject,
    html: `<p>${subject}</p>`,
    from_name: "Team",
    reply_to: "",
    attach_qr: false,
    attachments: [],
    created_by_email: "admin@example.com",
    created_at: "2026-10-02T15:00:00Z",
  };
}

/** Puts the store in the state of a template that has finished loading. */
function selectLoaded(resp: EmailTemplateResponse) {
  useEmailsStore.setState({
    selectedKey: resp.template.key,
    current: resp,
    draft: {
      name: resp.template.name,
      subject: resp.template.subject,
      html: resp.template.html,
      from_name: resp.template.from_name,
      reply_to: resp.template.reply_to,
      attach_qr: resp.template.attach_qr,
      attachments: resp.template.attachments,
    },
  });
}

beforeEach(() => {
  useEmailsStore.setState(useEmailsStore.getInitialState(), true);
});

describe("fetchTemplates", () => {
  it("loads the list", async () => {
    emailsApi.fetchEmailTemplates.mockResolvedValue({
      status: 200,
      data: { templates: [makeSummary("decision_accepted")] },
    });

    await useEmailsStore.getState().fetchTemplates();

    const state = useEmailsStore.getState();
    expect(state.templates.map((t) => t.key)).toEqual(["decision_accepted"]);
    expect(state.loadingList).toBe(false);
  });

  it("shows an error and clears loading on failure", async () => {
    emailsApi.fetchEmailTemplates.mockResolvedValue({
      status: 500,
      error: "boom",
    });

    await useEmailsStore.getState().fetchTemplates();

    expect(toast.error).toHaveBeenCalledWith("boom");
    expect(useEmailsStore.getState().loadingList).toBe(false);
  });
});

describe("selectTemplate", () => {
  it("loads the template into the draft", async () => {
    emailsApi.fetchEmailTemplate.mockResolvedValue({
      status: 200,
      data: makeResponse(),
    });

    await useEmailsStore.getState().selectTemplate("decision_accepted");

    const state = useEmailsStore.getState();
    expect(state.current?.template.key).toBe("decision_accepted");
    expect(state.draft?.html).toBe("<p>saved</p>");
  });

  it("drops a template the user clicked away from", async () => {
    let resolveFirst!: (v: unknown) => void;
    emailsApi.fetchEmailTemplate
      .mockReturnValueOnce(new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce({
        status: 200,
        data: makeResponse({ key: "qr_email", name: "QR" }),
      });

    const first = useEmailsStore.getState().selectTemplate("decision_accepted");
    await useEmailsStore.getState().selectTemplate("qr_email");
    resolveFirst({ status: 200, data: makeResponse() });
    await first;

    const state = useEmailsStore.getState();
    expect(state.selectedKey).toBe("qr_email");
    expect(state.current?.template.key).toBe("qr_email");
  });

  it("ignores an aborted request", async () => {
    const controller = new AbortController();
    emailsApi.fetchEmailTemplate.mockImplementation(async () => {
      controller.abort();
      return { status: 0, error: "Request aborted" };
    });

    await useEmailsStore
      .getState()
      .selectTemplate("decision_accepted", controller.signal);

    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe("draft edits", () => {
  it("resets to the built-in default without saving", () => {
    selectLoaded(makeResponse());

    useEmailsStore.getState().resetToDefault();

    const state = useEmailsStore.getState();
    expect(state.draft?.html).toBe("<p>default</p>");
    expect(state.draft?.subject).toBe("Default");
    expect(emailsApi.saveEmailTemplate).not.toHaveBeenCalled();
  });

  it("loads a past version but keeps the name", () => {
    selectLoaded(makeResponse({ name: "Accepted" }));

    useEmailsStore.getState().loadVersion(makeVersion("Old subject"));

    const draft = useEmailsStore.getState().draft;
    expect(draft?.subject).toBe("Old subject");
    expect(draft?.from_name).toBe("Team");
    expect(draft?.name).toBe("Accepted");
  });

  it("discards edits back to the saved template", () => {
    selectLoaded(makeResponse());
    useEmailsStore.getState().updateDraft({ html: "<p>edited</p>" });

    useEmailsStore.getState().discardChanges();

    expect(useEmailsStore.getState().draft?.html).toBe("<p>saved</p>");
  });
});

describe("save", () => {
  it("saves the draft and marks the list entry edited", async () => {
    useEmailsStore.setState({
      templates: [makeSummary("decision_accepted")],
    });
    selectLoaded(makeResponse());
    useEmailsStore.getState().updateDraft({ html: "<p>edited</p>" });
    emailsApi.saveEmailTemplate.mockResolvedValue({
      status: 200,
      data: makeResponse({
        html: "<p>edited</p>",
        updated_at: "2026-10-03T15:00:00Z",
      }),
    });

    expect(await useEmailsStore.getState().save()).toBe(true);

    expect(emailsApi.saveEmailTemplate).toHaveBeenCalledWith(
      "decision_accepted",
      expect.objectContaining({ html: "<p>edited</p>" }),
    );
    const state = useEmailsStore.getState();
    expect(state.current?.template.html).toBe("<p>edited</p>");
    expect(state.templates[0]).toMatchObject({
      customized: true,
      updated_at: "2026-10-03T15:00:00Z",
    });
    expect(state.saving).toBe(false);
  });

  it("keeps the draft and shows the server's reason when refused", async () => {
    selectLoaded(makeResponse());
    useEmailsStore.getState().updateDraft({ html: "<p>no link</p>" });
    emailsApi.saveEmailTemplate.mockResolvedValue({
      status: 400,
      error: "the sign-in email must include {{.MagicLink}}",
    });

    expect(await useEmailsStore.getState().save()).toBe(false);

    expect(toast.error).toHaveBeenCalledWith(
      "the sign-in email must include {{.MagicLink}}",
    );
    expect(useEmailsStore.getState().draft?.html).toBe("<p>no link</p>");
    expect(useEmailsStore.getState().saving).toBe(false);
  });

  it("doesn't overwrite another template opened during the save", async () => {
    selectLoaded(makeResponse());
    let resolveSave!: (v: unknown) => void;
    emailsApi.saveEmailTemplate.mockReturnValue(
      new Promise((r) => (resolveSave = r)),
    );

    const saving = useEmailsStore.getState().save();
    selectLoaded(makeResponse({ key: "qr_email", name: "QR" }));
    resolveSave({ status: 200, data: makeResponse({ html: "<p>x</p>" }) });
    await saving;

    expect(useEmailsStore.getState().current?.template.key).toBe("qr_email");
  });
});

describe("campaigns", () => {
  it("adds a new campaign to the list and opens it", async () => {
    emailsApi.createEmailTemplate.mockResolvedValue({
      status: 201,
      data: makeResponse(
        { key: "c1", name: "RSVP reminder" },
        { kind: "campaign", default: null },
      ),
    });

    expect(
      await useEmailsStore.getState().createCampaign("RSVP reminder"),
    ).toBe("c1");

    const state = useEmailsStore.getState();
    expect(state.templates).toEqual([
      expect.objectContaining({ key: "c1", kind: "campaign" }),
    ]);
    expect(state.selectedKey).toBe("c1");
    expect(state.draft?.name).toBe("RSVP reminder");
  });

  it("removes a deleted campaign and clears the selection", async () => {
    useEmailsStore.setState({ templates: [makeSummary("c1")] });
    selectLoaded(makeResponse({ key: "c1" }, { kind: "campaign" }));
    emailsApi.deleteEmailTemplate.mockResolvedValue({ status: 204 });

    expect(await useEmailsStore.getState().deleteCampaign()).toBe(true);

    const state = useEmailsStore.getState();
    expect(state.templates).toEqual([]);
    expect(state.selectedKey).toBeNull();
  });
});

describe("sendTest", () => {
  it("sends the unsaved draft and says where it went", async () => {
    selectLoaded(makeResponse());
    useEmailsStore.getState().updateDraft({ subject: "Draft subject" });
    emailsApi.sendTestEmail.mockResolvedValue({
      status: 200,
      data: { sent_to: "me@example.com" },
    });

    expect(await useEmailsStore.getState().sendTest()).toBe(true);

    expect(emailsApi.sendTestEmail).toHaveBeenCalledWith(
      "decision_accepted",
      expect.objectContaining({ subject: "Draft subject" }),
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Test email sent to me@example.com",
    );
    expect(useEmailsStore.getState().sendingTest).toBe(false);
  });
});
