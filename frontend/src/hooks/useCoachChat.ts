import { useReducer, useMemo, useCallback, useRef, useEffect } from "react";
import {
  CoachSession,
  ChatMessage,
  Consultation,
  ConsultationChat,
  ViewMode,
  generateTempId,
} from "@/lib/coach-utils";
import {
  apiListCoachSessions,
  apiGetCoachSession,
  apiCreateCoachSession,
  apiDeleteCoachSession,
  apiSendCoachMessage,
  apiCreateConsultation,
  apiSendChat,
  apiListConsultations,
  apiListChat,
  getWsConsultationUrl,
} from "@/lib/api";

interface CoachChatState {
  sessions: CoachSession[];
  activeSessionId: string | null;
  messages: ChatMessage[];
  isTyping: boolean;
  isChatLoading: boolean;
  consultations: Consultation[];
  consultationsLoaded: boolean;
  activeConsultationId: string | null;
  consultationChats: ConsultationChat[];
  consultationSending: boolean;
  wsConnected: boolean;
  viewMode: ViewMode;
  sidebarOpen: boolean;
  input: string;
  consultationInput: string;
  konsultasiStatus: Record<string, "idle" | "loading" | "sent" | "error">;
}

type CoachChatAction =
  | { type: "SET_SESSIONS"; sessions: CoachSession[] }
  | { type: "SELECT_SESSION"; sessionId: string }
  | { type: "SELECT_DRAFT_SESSION" }
  | { type: "START_SESSION_LOAD"; sessionId: string }
  | { type: "FINISH_SESSION_LOAD"; messages: ChatMessage[] }
  | {
      type: "FINISH_INITIAL_LOAD";
      sessions: CoachSession[];
      activeSessionId: string;
      messages: ChatMessage[];
    }
  | { type: "SET_CHAT_LOADING"; loading: boolean }
  | { type: "SET_MESSAGES"; messages: ChatMessage[] }
  | { type: "ADD_MESSAGE"; message: ChatMessage }
  | { type: "UPDATE_SESSION"; session: CoachSession }
  | { type: "REMOVE_SESSION"; sessionId: string }
  | { type: "SET_IS_TYPING"; isTyping: boolean }
  | { type: "SET_CONSULTATIONS"; consultations: Consultation[]; loaded?: boolean }
  | {
      type: "UPDATE_CONSULTATION";
      consultationId: string;
      patch: Partial<Pick<Consultation, "status" | "handled_by" | "nutritionist_notes">>;
    }
  | { type: "SELECT_CONSULTATION"; consultationId: string }
  | { type: "START_CONSULTATION_LOAD"; consultationId: string }
  | {
      type: "FINISH_CONSULTATION_LOAD";
      chats: ConsultationChat[];
      consultations?: Consultation[];
      wsConnected: boolean;
    }
  | { type: "SET_CONSULTATION_CHATS"; chats: ConsultationChat[] }
  | { type: "ADD_CONSULTATION_CHAT"; chat: ConsultationChat }
  | { type: "SET_CONSULTATION_SENDING"; sending: boolean }
  | { type: "SET_WS_CONNECTED"; connected: boolean }
  | { type: "SET_VIEW_MODE"; mode: ViewMode }
  | { type: "SET_SIDEBAR_OPEN"; open: boolean }
  | { type: "SET_INPUT"; input: string }
  | { type: "SET_CONSULTATION_INPUT"; input: string }
  | { type: "SET_KONSULTASI_STATUS"; msgId: string; status: "idle" | "loading" | "sent" | "error" };

function coachChatReducer(state: CoachChatState, action: CoachChatAction): CoachChatState {
  switch (action.type) {
    case "SET_SESSIONS":
      return { ...state, sessions: action.sessions };
    case "SELECT_SESSION":
      return {
        ...state,
        viewMode: "coach",
        activeSessionId: action.sessionId,
        activeConsultationId: null,
        sidebarOpen: false,
      };
    case "SELECT_DRAFT_SESSION":
      return {
        ...state,
        viewMode: "coach",
        activeSessionId: "draft",
        activeConsultationId: null,
        messages: [],
        consultationChats: [],
        wsConnected: false,
        isChatLoading: false,
        sidebarOpen: false,
        input: "",
      };
    case "START_SESSION_LOAD":
      return {
        ...state,
        viewMode: "coach",
        activeSessionId: action.sessionId,
        activeConsultationId: null,
        messages: [],
        consultationChats: [],
        wsConnected: false,
        isChatLoading: true,
        sidebarOpen: false,
      };
    case "FINISH_SESSION_LOAD":
      return {
        ...state,
        messages: action.messages,
        isChatLoading: false,
      };
    case "FINISH_INITIAL_LOAD":
      return {
        ...state,
        viewMode: "coach",
        sessions: action.sessions,
        activeSessionId: action.activeSessionId,
        activeConsultationId: null,
        messages: action.messages,
        isChatLoading: false,
      };
    case "SET_CHAT_LOADING":
      return { ...state, isChatLoading: action.loading };
    case "SET_MESSAGES":
      return { ...state, messages: action.messages };
    case "ADD_MESSAGE":
      return { ...state, messages: [...state.messages, action.message] };
    case "UPDATE_SESSION":
      return {
        ...state,
        sessions: state.sessions.map((s) => (s.id === action.session.id ? action.session : s)),
      };
    case "REMOVE_SESSION":
      return {
        ...state,
        sessions: state.sessions.filter((s) => s.id !== action.sessionId),
        activeSessionId: state.activeSessionId === action.sessionId ? null : state.activeSessionId,
        messages: state.activeSessionId === action.sessionId ? [] : state.messages,
      };
    case "SET_IS_TYPING":
      return { ...state, isTyping: action.isTyping };
    case "SET_CONSULTATIONS":
      return {
        ...state,
        consultations: action.consultations,
        consultationsLoaded: action.loaded !== undefined ? action.loaded : state.consultationsLoaded,
      };
    case "UPDATE_CONSULTATION":
      return {
        ...state,
        consultations: state.consultations.map((c) =>
          c.id === action.consultationId ? { ...c, ...action.patch } : c
        ),
      };
    case "SELECT_CONSULTATION":
      return {
        ...state,
        viewMode: "consultation",
        activeConsultationId: action.consultationId,
        activeSessionId: null,
        sidebarOpen: false,
      };
    case "START_CONSULTATION_LOAD":
      return {
        ...state,
        viewMode: "consultation",
        activeConsultationId: action.consultationId,
        activeSessionId: null,
        consultationChats: [],
        messages: [],
        wsConnected: false,
        isChatLoading: true,
        sidebarOpen: false,
      };
    case "FINISH_CONSULTATION_LOAD":
      return {
        ...state,
        consultationChats: action.chats,
        consultations: action.consultations ?? state.consultations,
        consultationsLoaded: action.consultations ? true : state.consultationsLoaded,
        wsConnected: action.wsConnected,
        isChatLoading: false,
      };
    case "SET_CONSULTATION_CHATS":
      return { ...state, consultationChats: action.chats };
    case "ADD_CONSULTATION_CHAT":
      if (state.consultationChats.some((m) => m.id === action.chat.id && action.chat.id !== "")) {
        return state;
      }
      return { ...state, consultationChats: [...state.consultationChats, action.chat] };
    case "SET_CONSULTATION_SENDING":
      return { ...state, consultationSending: action.sending };
    case "SET_WS_CONNECTED":
      return { ...state, wsConnected: action.connected };
    case "SET_VIEW_MODE":
      return { ...state, viewMode: action.mode };
    case "SET_SIDEBAR_OPEN":
      return { ...state, sidebarOpen: action.open };
    case "SET_INPUT":
      return { ...state, input: action.input };
    case "SET_CONSULTATION_INPUT":
      return { ...state, consultationInput: action.input };
    case "SET_KONSULTASI_STATUS":
      return {
        ...state,
        konsultasiStatus: { ...state.konsultasiStatus, [action.msgId]: action.status },
      };
    default:
      return state;
  }
}

interface UseCoachChatOptions {
  initialSessions?: CoachSession[];
  initialMessages?: ChatMessage[];
  initialConsultations?: Consultation[];
}

export function useCoachChat(options: UseCoachChatOptions = {}) {
  const { initialSessions = [], initialMessages = [], initialConsultations = [] } = options;

  const [state, dispatch] = useReducer(coachChatReducer, {
    sessions: initialSessions,
    activeSessionId: initialSessions.length > 0 ? initialSessions[0].id : "draft",
    messages: initialMessages,
    isTyping: false,
    isChatLoading: initialSessions.length === 0,
    consultations: initialConsultations,
    consultationsLoaded: initialConsultations.length > 0,
    activeConsultationId: null,
    consultationChats: [],
    consultationSending: false,
    wsConnected: false,
    viewMode: "coach",
    sidebarOpen: false,
    input: "",
    consultationInput: "",
    konsultasiStatus: {},
  });

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const loadRequestIdRef = useRef(0);

  // Derived values using useMemo
  const activeSession = useMemo(
    () => state.sessions.find((s) => s.id === state.activeSessionId) || null,
    [state.sessions, state.activeSessionId]
  );

  const activeConsultation = useMemo(
    () => state.consultations.find((c) => c.id === state.activeConsultationId) || null,
    [state.consultations, state.activeConsultationId]
  );

  const pendingConsultationsCount = useMemo(
    () => state.consultations.filter((c) => c.status === "pending").length,
    [state.consultations]
  );

  // Auto-scroll on chat changes
  useEffect(() => {
    if (!state.isChatLoading) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [state.messages, state.isTyping, state.consultationChats, state.isChatLoading]);

  // Clean up WebSocket on unmount
  useEffect(() => {
    return () => {
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, []);

  // Fetch initial sessions if none provided from SSR
  useEffect(() => {
    if (initialSessions.length > 0) return;

    let ignore = false;
    const reqId = ++loadRequestIdRef.current;

    apiListCoachSessions()
      .then(async ({ ok, data }) => {
        if (ignore || reqId !== loadRequestIdRef.current) return;
        if (ok && Array.isArray(data) && data.length > 0) {
          const firstId = data[0].id;
          const res = await apiGetCoachSession(firstId);
          if (ignore || reqId !== loadRequestIdRef.current) return;
          dispatch({
            type: "FINISH_INITIAL_LOAD",
            sessions: data,
            activeSessionId: firstId,
            messages: res.ok ? res.data.messages || [] : [],
          });
        } else {
          dispatch({
            type: "FINISH_INITIAL_LOAD",
            sessions: ok && Array.isArray(data) ? data : [],
            activeSessionId: "draft",
            messages: [],
          });
        }
      })
      .catch((err) => {
        console.error(err);
        if (!ignore && reqId === loadRequestIdRef.current) {
          dispatch({ type: "SET_CHAT_LOADING", loading: false });
        }
      });

    return () => {
      ignore = true;
    };
  }, [initialSessions.length]);

  // Stable callbacks using useCallback
  const closeWs = useCallback(() => {
    if (wsRef.current) {
      const oldWs = wsRef.current;
      wsRef.current = null;
      oldWs.onopen = null;
      oldWs.onmessage = null;
      oldWs.onclose = null;
      oldWs.onerror = null;
      oldWs.close();
      dispatch({ type: "SET_WS_CONNECTED", connected: false });
    }
  }, []);

  const selectSession = useCallback(
    async (sessionId: string) => {
      if (state.viewMode === "coach" && state.activeSessionId === sessionId && !state.isChatLoading) {
        return;
      }

      const reqId = ++loadRequestIdRef.current;
      closeWs();

      if (sessionId === "draft") {
        dispatch({ type: "SELECT_DRAFT_SESSION" });
        return;
      }

      dispatch({ type: "START_SESSION_LOAD", sessionId });
      try {
        const { ok, data } = await apiGetCoachSession(sessionId);
        if (reqId !== loadRequestIdRef.current) return;
        dispatch({
          type: "FINISH_SESSION_LOAD",
          messages: ok ? data.messages || [] : [],
        });
      } catch (e) {
        console.error(e);
        if (reqId === loadRequestIdRef.current) {
          dispatch({ type: "FINISH_SESSION_LOAD", messages: [] });
        }
      }
    },
    [closeWs, state.viewMode, state.activeSessionId, state.isChatLoading]
  );

  // When creating a new session, do not persist to backend until first message is sent
  const handleNewSession = useCallback(() => {
    loadRequestIdRef.current += 1;
    closeWs();
    dispatch({ type: "SELECT_DRAFT_SESSION" });
  }, [closeWs]);

  const handleDeleteSession = useCallback(
    async (e: React.MouseEvent, sessionId: string) => {
      e.stopPropagation();
      if (!confirm("Hapus sesi konsultasi ini?")) return;
      try {
        const { ok } = await apiDeleteCoachSession(sessionId);
        if (ok) {
          dispatch({ type: "REMOVE_SESSION", sessionId });
          if (state.activeSessionId === sessionId) {
            loadRequestIdRef.current += 1;
            dispatch({ type: "SELECT_DRAFT_SESSION" });
          }
        }
      } catch (e) {
        console.error(e);
      }
    },
    [state.activeSessionId]
  );

  const sendMessage = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      let targetSessionId = state.activeSessionId;

      // Lazy session creation: if in draft mode, persist the session to backend now!
      if (!targetSessionId || targetSessionId === "draft") {
        try {
          const title = trimmed.length > 38 ? `${trimmed.slice(0, 35)}...` : trimmed;
          const { ok, data } = await apiCreateCoachSession(title);
          if (!ok || !data) {
            alert(data?.error || "Gagal membuat sesi konsultasi.");
            return;
          }
          const createdId: string = data.id;
          targetSessionId = createdId;
          dispatch({ type: "SET_SESSIONS", sessions: [data, ...state.sessions] });
          dispatch({ type: "SELECT_SESSION", sessionId: createdId });
        } catch (err) {
          console.error("Failed to create session on first message:", err);
          alert("Terjadi kesalahan jaringan.");
          return;
        }
      }

      if (!targetSessionId) return;

      const userMsg: ChatMessage = {
        id: generateTempId("temp"),
        session_id: targetSessionId,
        sender: "user",
        message: trimmed,
        needs_consultation: false,
        sent_at: new Date().toISOString(),
      };

      dispatch({ type: "ADD_MESSAGE", message: userMsg });
      dispatch({ type: "SET_INPUT", input: "" });
      dispatch({ type: "SET_IS_TYPING", isTyping: true });

      try {
        const res = await apiSendCoachMessage(targetSessionId, trimmed);
        if (res.ok) {
          const aiMsg: ChatMessage = {
            id: generateTempId("temp-ai"),
            session_id: targetSessionId,
            sender: "ai",
            message: res.data.reply,
            needs_consultation: res.data.needs_consultation,
            sent_at: new Date().toISOString(),
            rag_sources: Array.isArray(res.data.rag_sources) ? res.data.rag_sources : undefined,
          };
          dispatch({ type: "ADD_MESSAGE", message: aiMsg });

          if (res.data.session) {
            dispatch({ type: "UPDATE_SESSION", session: res.data.session });
          }
        } else {
          dispatch({
            type: "ADD_MESSAGE",
            message: {
              id: generateTempId("temp-err"),
              session_id: targetSessionId,
              sender: "ai",
              message: "Maaf, sistem AI sedang mengalami kendala. Silakan coba beberapa saat lagi.",
              needs_consultation: false,
              sent_at: new Date().toISOString(),
            },
          });
        }
      } catch (e) {
        console.error(e);
      } finally {
        dispatch({ type: "SET_IS_TYPING", isTyping: false });
      }
    },
    [state.activeSessionId, state.sessions]
  );

  const loadConsultations = useCallback(async () => {
    try {
      const { ok, data } = await apiListConsultations();
      if (ok && Array.isArray(data)) {
        dispatch({ type: "SET_CONSULTATIONS", consultations: data, loaded: true });
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  const handleShowConsultations = useCallback(async () => {
    if (!state.consultationsLoaded) {
      await loadConsultations();
    }
  }, [state.consultationsLoaded, loadConsultations]);

  const connectWebSocket = useCallback(
    (consultationId: string): Promise<boolean> => {
      closeWs();

      return new Promise((resolve) => {
        let settled = false;
        const settle = (connected: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          resolve(connected);
        };

        const timeoutId = setTimeout(() => {
          settle(wsRef.current?.readyState === WebSocket.OPEN);
        }, 1500);

        let ws: WebSocket;
        try {
          ws = new WebSocket(getWsConsultationUrl(consultationId));
        } catch (err) {
          console.error("WS init error:", err);
          settle(false);
          return;
        }

        wsRef.current = ws;

        ws.onopen = () => {
          if (wsRef.current !== ws) {
            settle(false);
            return;
          }
          dispatch({ type: "SET_WS_CONNECTED", connected: true });
          settle(true);
        };

        ws.onmessage = (event) => {
          if (wsRef.current !== ws) return;
          try {
            const data = JSON.parse(event.data);
            if (data.type === "chat_message") {
              const newMsg: ConsultationChat = {
                id: data.id || generateTempId("ws"),
                consultation_id: consultationId,
                sender: data.sender,
                message: data.message,
                sent_at: data.sent_at,
              };
              dispatch({ type: "ADD_CONSULTATION_CHAT", chat: newMsg });

              apiListConsultations().then(({ ok, data }) => {
                if (wsRef.current === ws && ok && Array.isArray(data)) {
                  dispatch({ type: "SET_CONSULTATIONS", consultations: data });
                }
              });
            } else if (data.type === "consultation_update") {
              const patch: Partial<Pick<Consultation, "status" | "handled_by" | "nutritionist_notes">> = {};
              if (data.status) patch.status = data.status;
              if (data.handled_by !== undefined) patch.handled_by = data.handled_by;
              if (data.nutritionist_notes !== undefined) patch.nutritionist_notes = data.nutritionist_notes;
              dispatch({ type: "UPDATE_CONSULTATION", consultationId, patch });
            }
          } catch (e) {
            console.error("WS error:", e);
          }
        };

        ws.onclose = () => {
          if (wsRef.current !== ws) {
            settle(false);
            return;
          }
          dispatch({ type: "SET_WS_CONNECTED", connected: false });
          settle(false);
        };

        ws.onerror = () => {
          if (wsRef.current !== ws) {
            settle(false);
            return;
          }
          dispatch({ type: "SET_WS_CONNECTED", connected: false });
          settle(false);
        };
      });
    },
    [closeWs]
  );

  const selectConsultation = useCallback(
    async (consultationId: string) => {
      if (
        state.viewMode === "consultation" &&
        state.activeConsultationId === consultationId &&
        !state.isChatLoading
      ) {
        return;
      }

      const reqId = ++loadRequestIdRef.current;
      dispatch({ type: "START_CONSULTATION_LOAD", consultationId });

      const [chatResult, listResult, wsResult] = await Promise.allSettled([
        apiListChat(consultationId),
        apiListConsultations(),
        connectWebSocket(consultationId),
      ]);

      if (reqId !== loadRequestIdRef.current) return;

      const chats =
        chatResult.status === "fulfilled" &&
        chatResult.value.ok &&
        Array.isArray(chatResult.value.data)
          ? chatResult.value.data
          : [];

      const consultations =
        listResult.status === "fulfilled" &&
        listResult.value.ok &&
        Array.isArray(listResult.value.data)
          ? listResult.value.data
          : undefined;

      const wsConnected =
        wsRef.current?.readyState === WebSocket.OPEN ||
        (wsResult.status === "fulfilled" && wsResult.value);

      dispatch({
        type: "FINISH_CONSULTATION_LOAD",
        chats,
        consultations,
        wsConnected,
      });
    },
    [connectWebSocket, state.viewMode, state.activeConsultationId, state.isChatLoading]
  );

  const handleSendConsultationChat = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!state.consultationInput.trim() || !state.activeConsultationId || state.consultationSending) return;

      dispatch({ type: "SET_CONSULTATION_SENDING", sending: true });
      const text = state.consultationInput.trim();
      dispatch({ type: "SET_CONSULTATION_INPUT", input: "" });

      try {
        const { ok, data } = await apiSendChat(state.activeConsultationId, text, "user");
        if (ok) {
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                id: data?.id || generateTempId("sent"),
                message: text,
                sender: "user",
                sent_at: new Date().toISOString(),
              })
            );
          } else {
            dispatch({
              type: "ADD_CONSULTATION_CHAT",
              chat: {
                id: data?.id || generateTempId("local"),
                consultation_id: state.activeConsultationId,
                sender: "user",
                message: text,
                sent_at: new Date().toISOString(),
              },
            });
          }
        }
      } catch (e) {
        console.error(e);
      } finally {
        dispatch({ type: "SET_CONSULTATION_SENDING", sending: false });
      }
    },
    [state.consultationInput, state.activeConsultationId, state.consultationSending]
  );

  const handleKirimKonsultasi = useCallback(
    async (msgId: string, contextMsgText: string) => {
      dispatch({ type: "SET_KONSULTASI_STATUS", msgId, status: "loading" });
      const pesanCoachbot = `Pasien membutuhkan konsultasi terkait riwayat percakapan. Sistem NutriCoach AI menyarankan penanganan langsung dari ahli gizi untuk kondisi ini. Konteks: "${contextMsgText.substring(0, 50)}..."`;

      try {
        const { ok, data } = await apiCreateConsultation(pesanCoachbot);
        if (ok && data?.id) {
          await apiSendChat(data.id, "Halo Ahli Gizi, saya diarahkan oleh NutriCoach AI untuk berkonsultasi.", "user");

          dispatch({ type: "SET_KONSULTASI_STATUS", msgId, status: "sent" });

          const closingMsg: ChatMessage = {
            id: generateTempId("closing"),
            session_id: state.activeSessionId || "",
            sender: "ai",
            message:
              'Permintaan konsultasi klinis Anda telah diteruskan ke **Ahli Gizi**.\n\nSilakan buka panel **"Konsultasi Ahli Gizi"** di sidebar kiri untuk melanjutkan diskusi secara langsung.',
            needs_consultation: false,
            sent_at: new Date().toISOString(),
          };
          dispatch({ type: "ADD_MESSAGE", message: closingMsg });

          await loadConsultations();

          setTimeout(async () => {
            if (state.activeSessionId) {
              const currentId = state.activeSessionId;
              dispatch({ type: "REMOVE_SESSION", sessionId: currentId });
              await apiDeleteCoachSession(currentId);
            }
          }, 3000);
        } else {
          throw new Error("Failed to create consultation");
        }
      } catch {
        dispatch({ type: "SET_KONSULTASI_STATUS", msgId, status: "error" });
        alert("Gagal mengirim permintaan konsultasi.");
      }
    },
    [state.activeSessionId, loadConsultations]
  );

  const setSidebarOpen = useCallback((open: boolean) => {
    dispatch({ type: "SET_SIDEBAR_OPEN", open });
  }, []);

  const setInput = useCallback((input: string) => {
    dispatch({ type: "SET_INPUT", input });
  }, []);

  const setConsultationInput = useCallback((input: string) => {
    dispatch({ type: "SET_CONSULTATION_INPUT", input });
  }, []);

  return {
    state,
    activeSession,
    activeConsultation,
    pendingConsultationsCount,
    messagesEndRef,
    setInput,
    setConsultationInput,
    setSidebarOpen,
    selectSession,
    handleNewSession,
    handleDeleteSession,
    sendMessage,
    loadConsultations,
    handleShowConsultations,
    selectConsultation,
    handleSendConsultationChat,
    handleKirimKonsultasi,
  };
}
