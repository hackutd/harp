import { toast } from "sonner";
import { create } from "zustand";

import { errorAlert } from "@/shared/lib/api";

import {
  createEmailTemplate,
  deleteEmailTemplate,
  fetchEmailTemplate,
  fetchEmailTemplates,
  fetchEmailTemplateVersions,
  saveEmailTemplate,
  sendTestEmail,
} from "./api";
import type {
  EmailDraft,
  EmailTemplateResponse,
  EmailTemplateSummary,
  EmailTemplateVersion,
} from "./types";
import { draftFrom } from "./utils";

export interface EmailsState {
  templates: EmailTemplateSummary[];
  loadingList: boolean;
  selectedKey: string | null;
  /** The selected template as saved; null while it loads. */
  current: EmailTemplateResponse | null;
  /** Unsaved edits to the selected template. */
  draft: EmailDraft | null;
  saving: boolean;
  sendingTest: boolean;
  /** History of the selected template; null until fetched. */
  versions: EmailTemplateVersion[] | null;

  fetchTemplates: (signal?: AbortSignal) => Promise<void>;
  selectTemplate: (key: string, signal?: AbortSignal) => Promise<void>;
  updateDraft: (patch: Partial<EmailDraft>) => void;
  discardChanges: () => void;
  resetToDefault: () => void;
  loadVersion: (version: EmailTemplateVersion) => void;
  fetchVersions: (signal?: AbortSignal) => Promise<void>;
  save: () => Promise<boolean>;
  sendTest: () => Promise<boolean>;
  createCampaign: (name: string) => Promise<string | null>;
  deleteCampaign: () => Promise<boolean>;
}

function draftOf(resp: EmailTemplateResponse): EmailDraft {
  return draftFrom(resp.template, resp.template.name);
}

export const useEmailsStore = create<EmailsState>((set, get) => {
  // Applies a template the server just returned to the selection and the list.
  const applySaved = (resp: EmailTemplateResponse) => {
    const { key, name, updated_at } = resp.template;
    set((state) => ({
      selectedKey: key,
      current: resp,
      draft: draftOf(resp),
      versions: null,
      templates: state.templates.map((t) =>
        t.key === key ? { ...t, name, customized: true, updated_at } : t,
      ),
    }));
  };

  return {
    templates: [],
    loadingList: false,
    selectedKey: null,
    current: null,
    draft: null,
    saving: false,
    sendingTest: false,
    versions: null,

    fetchTemplates: async (signal) => {
      set({ loadingList: true });
      const res = await fetchEmailTemplates(signal);
      if (signal?.aborted) return;

      if (res.status === 200 && res.data) {
        set({ templates: res.data.templates, loadingList: false });
      } else {
        errorAlert(res);
        set({ loadingList: false });
      }
    },

    selectTemplate: async (key, signal) => {
      set({ selectedKey: key, current: null, draft: null, versions: null });
      const res = await fetchEmailTemplate(key, signal);
      // Drop a template the user has already clicked away from.
      if (signal?.aborted || get().selectedKey !== key) return;

      if (res.status === 200 && res.data) {
        set({ current: res.data, draft: draftOf(res.data) });
      } else {
        errorAlert(res);
      }
    },

    updateDraft: (patch) => {
      const draft = get().draft;
      if (draft) set({ draft: { ...draft, ...patch } });
    },

    discardChanges: () => {
      const current = get().current;
      if (current) set({ draft: draftOf(current) });
    },

    resetToDefault: () => {
      const { current, draft } = get();
      if (current?.default && draft) {
        set({ draft: draftFrom(current.default, draft.name) });
      }
    },

    loadVersion: (version) => {
      const draft = get().draft;
      if (draft) set({ draft: draftFrom(version, draft.name) });
    },

    fetchVersions: async (signal) => {
      const key = get().selectedKey;
      if (!key) return;
      set({ versions: null });
      const res = await fetchEmailTemplateVersions(key, signal);
      if (signal?.aborted || get().selectedKey !== key) return;

      if (res.status === 200 && res.data) {
        set({ versions: res.data.versions });
      } else {
        errorAlert(res);
        set({ versions: [] });
      }
    },

    save: async () => {
      const { selectedKey: key, draft } = get();
      if (!key || !draft) return false;
      set({ saving: true });
      const res = await saveEmailTemplate(key, draft);
      set({ saving: false });

      if (res.status === 200 && res.data) {
        // The user may have moved on while the save was in flight.
        if (get().selectedKey === key) applySaved(res.data);
        toast.success("Email saved");
        return true;
      }
      errorAlert(res);
      return false;
    },

    sendTest: async () => {
      const { selectedKey: key, draft } = get();
      if (!key || !draft) return false;
      set({ sendingTest: true });
      const res = await sendTestEmail(key, draft);
      set({ sendingTest: false });

      if (res.status === 200 && res.data) {
        toast.success(`Test email sent to ${res.data.sent_to}`);
        return true;
      }
      errorAlert(res);
      return false;
    },

    createCampaign: async (name) => {
      set({ saving: true });
      const res = await createEmailTemplate(name);
      set({ saving: false });

      if (res.status === 201 && res.data) {
        const { template, kind, description } = res.data;
        set((state) => ({
          templates: [
            ...state.templates,
            {
              key: template.key,
              name: template.name,
              kind,
              description,
              customized: true,
              updated_at: template.updated_at,
            },
          ],
        }));
        applySaved(res.data);
        return template.key;
      }
      errorAlert(res);
      return null;
    },

    deleteCampaign: async () => {
      const key = get().selectedKey;
      if (!key) return false;
      set({ saving: true });
      const res = await deleteEmailTemplate(key);
      set({ saving: false });

      if (res.status === 204) {
        set((state) => ({
          templates: state.templates.filter((t) => t.key !== key),
          selectedKey: null,
          current: null,
          draft: null,
          versions: null,
        }));
        toast.success("Email deleted");
        return true;
      }
      errorAlert(res);
      return false;
    },
  };
});
