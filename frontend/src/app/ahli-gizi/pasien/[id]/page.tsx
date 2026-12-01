"use client";

import { useState, useEffect, useCallback, useRef, FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import styles from "./chat.module.css";
import {
  apiGetMe,
  apiGetPatientDetails,
  apiListChat,
  apiSendChat,
  apiDeleteChat,
  apiUpdateConsultation,
  apiGetWsToken,
  getWsConsultationUrl,
} from "@/lib/api";
import { formatFoodLabel } from "@/lib/food-labels";
import {
  ConsultationBucket,
  MAX_CONSULTATION_CHAT_LENGTH,
  MAX_NUTRITIONIST_NOTES_LENGTH,
  POLLING_FALLBACK_INTERVAL_MS,
  WS_HEARTBEAT_INTERVAL_MS,
  classifyConsultation,
  formatConsultationPreview,
  formatDateTimeWib,
} from "@/components/coach/types";
import { useAutoRefresh } from "@/lib/useAutoRefresh";

interface ChatMsg {
  id: string;
  sender: "user" | "nutritionist";
  message: string;
  sent_at: string;
}

interface PatientProfile {
  full_name?: string;
  email?: string;
  age?: number;
  weight?: number;
  height?: number;
  gender?: string;
  activity_level?: string;
  goal?: string;
  daily_calorie_target?: number;
}

interface FoodRecord {
  id: string;
  food_name: string;
  calories: number;
  protein?: number;
  carbs?: number;
  fat?: number;
  fiber?: number;
  sugar?: number;
  recorded_at: string;
  emoji?: string;
}

const activityLabels: Record<string, string> = {
  sedentary: "Tidak Aktif",
  light: "Ringan",
  moderate: "Sedang",
  active: "Aktif",
  veryActive: "Sangat Aktif",
};

const goalLabels: Record<string, string> = {
  lose: "Turunkan Berat",
  maintain: "Pertahankan",
  gain: "Naikkan Berat",
};

function displayPatientFoodName(rawName: string): string {
  return rawName.includes("_") ? formatFoodLabel(rawName) : rawName;
}

export default function ConsultationChatPage() {
  const params = useParams();
  const router = useRouter();
  const consultationId = params.id as string;

  const [myDoctorName, setMyDoctorName] = useState("");
  const [handledBy, setHandledBy] = useState("");
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [foodHistory, setFoodHistory] = useState<FoodRecord[]>([]);
  const [foodHistoryError, setFoodHistoryError] = useState(false);
  const [refreshingFood, setRefreshingFood] = useState(false);
  const [chatMsgs, setChatMsgs] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sidebarTab, setSidebarTab] = useState<"profile" | "food">("profile");
  const [consultationStatus, setConsultationStatus] =
    useState<ConsultationBucket>("waiting");
  const [coachMessage, setCoachMessage] = useState("");
  const [catatan, setCatatan] = useState("");
  const [savedCatatan, setSavedCatatan] = useState("");
  const [notesFeedback, setNotesFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);
  const [savingCatatan, setSavingCatatan] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [deletingMsgId, setDeletingMsgId] = useState<string | null>(null);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reqIdRef = useRef(0);
  const prevLastMsgIdRef = useRef<string | null>(null);
  const catatanDirtyRef = useRef(false);

  const isClosed =
    consultationStatus === "completed" || consultationStatus === "cancelled";
  const isHandledByOther = Boolean(
    handledBy.trim() && myDoctorName && handledBy.trim() !== myDoctorName
  );
  const isReadOnly = isClosed || isHandledByOther;
  const hasUnsavedNotes = catatan !== savedCatatan;
  const liveWsConnected = wsConnected && !loading && !loadError && !isClosed;

  useEffect(() => {
    catatanDirtyRef.current = hasUnsavedNotes;
  }, [hasUnsavedNotes]);

  // Warn before closing tab or clicking layout navigation if clinical notes have unsaved edits
  useEffect(() => {
    if (!hasUnsavedNotes) {
      delete document.documentElement.dataset.unsavedAgNotes;
      return;
    }
    document.documentElement.dataset.unsavedAgNotes = "1";
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      delete document.documentElement.dataset.unsavedAgNotes;
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [hasUnsavedNotes]);

  const applyDetailsPayload = useCallback(
    (data: {
      profile?: PatientProfile;
      food_history?: FoodRecord[];
      food_history_error?: boolean;
      consultation?: {
        status: "pending" | "completed" | "cancelled";
        handled_by?: string;
        nutritionist_notes?: string;
        coach_message?: string;
      };
    }) => {
      setProfile(data.profile || null);
      setFoodHistory(Array.isArray(data.food_history) ? data.food_history : []);
      setFoodHistoryError(Boolean(data.food_history_error));
      if (data.consultation) {
        const nextHandler = (data.consultation.handled_by || "").trim();
        setHandledBy(nextHandler);
        setConsultationStatus(classifyConsultation(data.consultation));
        const serverNotes = data.consultation.nutritionist_notes || "";
        setSavedCatatan(serverNotes);
        if (!catatanDirtyRef.current) {
          setCatatan(serverNotes);
        }
        setCoachMessage(data.consultation.coach_message || "");
      }
    },
    []
  );

  // Load patient & consultation details
  const loadDetails = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [meRes, detailRes] = await Promise.all([
        apiGetMe(),
        apiGetPatientDetails(consultationId),
      ]);
      if (reqId !== reqIdRef.current) return;
      if (meRes.ok && meRes.data) {
        setMyDoctorName((meRes.data.full_name || meRes.data.username || "").trim());
      }
      if (!detailRes.ok) {
        setLoadError(detailRes.data?.error || "Gagal memuat data konsultasi pasien.");
        return;
      }
      applyDetailsPayload(detailRes.data);
    } catch {
      if (reqId !== reqIdRef.current) return;
      setLoadError("Tidak dapat terhubung ke server.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [consultationId, applyDetailsPayload]);

  // Lightweight background refresh of patient meals & profile without wiping chat or unsaved notes
  const refreshPatientFood = useCallback(async () => {
    if (refreshingFood) return;
    setRefreshingFood(true);
    try {
      const { ok, data } = await apiGetPatientDetails(consultationId);
      if (ok && data) {
        applyDetailsPayload(data);
      }
    } catch {
      setFoodHistoryError(true);
    } finally {
      setRefreshingFood(false);
    }
  }, [consultationId, refreshingFood, applyDetailsPayload]);

  useEffect(() => {
    const rafId = requestAnimationFrame(() => {
      void loadDetails();
    });
    return () => {
      cancelAnimationFrame(rafId);
      reqIdRef.current += 1;
    };
  }, [loadDetails]);

  // Load chat history without replacing state reference if unchanged (prevents scroll yank)
  const loadChat = useCallback(async () => {
    try {
      const { ok, data } = await apiListChat(consultationId);
      if (ok && Array.isArray(data)) {
        setChatMsgs((prev) => {
          const sameLength = prev.length === data.length;
          const sameEnds =
            prev[0]?.id === data[0]?.id &&
            prev[prev.length - 1]?.id === data[data.length - 1]?.id;
          return sameLength && sameEnds ? prev : data;
        });
      }
    } catch {
      // Polling/initial chat load retries automatically on next cycle
    }
  }, [consultationId]);

  useEffect(() => {
    if (loading || loadError) return;
    const rafId = requestAnimationFrame(() => {
      void loadChat();
    });
    return () => cancelAnimationFrame(rafId);
  }, [loading, loadError, loadChat]);

  useAutoRefresh(
    () => {
      void refreshPatientFood();
    },
    30000,
    !loading && !loadError && !isClosed
  );

  // WebSocket with heartbeat ping and exponential-backoff auto-reconnect (open consultations only)
  useEffect(() => {
    if (loading || loadError || isClosed) {
      return;
    }

    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const clearHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (!active) return;
      const delay = Math.min(2000 * Math.pow(2, attempt), 30000);
      attempt += 1;
      reconnectTimer = setTimeout(connect, delay);
    };

    const connect = async () => {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
      const wsToken = await apiGetWsToken();
      if (!active) return;
      if (!wsToken) {
        setWsConnected(false);
        scheduleReconnect();
        return;
      }
      const ws = new WebSocket(getWsConsultationUrl(consultationId, wsToken));

      ws.onopen = () => {
        attempt = 0;
        if (!active) return;
        setWsConnected(true);
        clearHeartbeat();
        heartbeatTimer = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            try {
              ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
            } catch {}
          }
        }, WS_HEARTBEAT_INTERVAL_MS);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "chat_message") {
            setChatMsgs((prev) => {
              if (prev.some((m) => m.id === data.id && data.id !== "")) return prev;
              return [
                ...prev,
                {
                  id: data.id || `ws-${Date.now()}`,
                  sender: data.sender,
                  message: data.message,
                  sent_at: data.sent_at,
                },
              ];
            });
          } else if (data.type === "chat_deleted" && data.id) {
            setChatMsgs((prev) => prev.filter((m) => m.id !== data.id));
          } else if (data.type === "consultation_updated") {
            const nextHandler = (data.handled_by || "").trim();
            setHandledBy(nextHandler);
            setConsultationStatus(
              classifyConsultation({
                status: data.status || "pending",
                handled_by: nextHandler,
              })
            );
            if (typeof data.nutritionist_notes === "string") {
              setSavedCatatan(data.nutritionist_notes);
              if (!catatanDirtyRef.current) {
                setCatatan(data.nutritionist_notes);
              }
            }
          }
        } catch {}
      };

      ws.onclose = () => {
        clearHeartbeat();
        if (!active) return;
        setWsConnected(false);
        scheduleReconnect();
      };

      ws.onerror = () => {
        if (active) setWsConnected(false);
      };

      wsRef.current = ws;
    };

    connect();

    return () => {
      active = false;
      clearHeartbeat();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [consultationId, loading, loadError, isClosed]);

  // Fallback polling only when WebSocket is disconnected on open sessions
  useEffect(() => {
    if (liveWsConnected || loading || loadError || isClosed) return;
    const timer = setInterval(() => {
      void loadChat();
    }, POLLING_FALLBACK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [liveWsConnected, loading, loadError, isClosed, loadChat]);

  // Scroll to bottom only when a new message is appended (not on delete or identical polls)
  useEffect(() => {
    const lastId = chatMsgs[chatMsgs.length - 1]?.id ?? null;
    if (lastId && lastId !== prevLastMsgIdRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    prevLastMsgIdRef.current = lastId;
  }, [chatMsgs]);

  // Navigate back with unsaved clinical notes guard
  const handleBack = () => {
    if (
      hasUnsavedNotes &&
      !confirm("Catatan ahli gizi belum disimpan. Tetap keluar dari halaman ini?")
    ) {
      return;
    }
    router.push("/ahli-gizi/pasien");
  };

  // Send message
  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || chatSending || isReadOnly) return;

    setChatSending(true);
    const text = chatInput.trim();
    setChatInput("");

    try {
      const { ok, data } = await apiSendChat(consultationId, text);
      if (ok) {
        setChatMsgs((prev) => {
          const id = data?.id || `local-${Date.now()}`;
          if (prev.some((m) => m.id === id)) return prev;
          return [
            ...prev,
            {
              id,
              sender: data?.sender === "user" ? "user" : "nutritionist",
              message: data?.message || text,
              sent_at: data?.sent_at || new Date().toISOString(),
            },
          ];
        });
      } else {
        setChatInput(text);
        alert(data?.error || "Gagal mengirim balasan ke pasien.");
      }
    } catch {
      setChatInput(text);
      alert("Gagal terhubung ke server.");
    } finally {
      setChatSending(false);
    }
  };

  const handleDeleteMsg = async (chatId: string) => {
    if (deletingMsgId || isReadOnly) return;
    if (!confirm("Hapus pesan ini?")) return;
    setDeletingMsgId(chatId);
    try {
      const { ok, data } = await apiDeleteChat(chatId);
      if (ok) {
        setChatMsgs((prev) => prev.filter((m) => m.id !== chatId));
      } else {
        alert(data?.error || "Gagal menghapus pesan.");
      }
    } catch {
      alert("Gagal terhubung ke server.");
    } finally {
      setDeletingMsgId(null);
    }
  };

  const handleSaveNotes = async () => {
    if (savingCatatan || completing || isHandledByOther) return;
    setSavingCatatan(true);
    setNotesFeedback(null);
    try {
      const { ok, data } = await apiUpdateConsultation(consultationId, {
        nutritionist_notes: catatan,
      });
      if (ok) {
        setSavedCatatan(catatan);
        setNotesFeedback({ type: "ok", text: "Catatan tersimpan." });
      } else {
        setNotesFeedback({
          type: "err",
          text: data?.error || "Gagal menyimpan catatan.",
        });
      }
    } catch {
      setNotesFeedback({ type: "err", text: "Gagal terhubung ke server." });
    } finally {
      setSavingCatatan(false);
    }
  };

  // Single atomic PATCH: persists notes + status + handler and emits closing chat once server-side
  const handleSelesai = async () => {
    if (completing || isReadOnly) return;
    if (!confirm("Tandai konsultasi ini sebagai selesai?")) return;

    setCompleting(true);
    setNotesFeedback(null);
    try {
      const closeRes = await apiUpdateConsultation(consultationId, {
        status: "completed",
        nutritionist_notes: catatan,
      });
      if (!closeRes.ok) {
        alert(closeRes.data?.error || "Gagal menandai konsultasi selesai.");
        return;
      }

      setSavedCatatan(catatan);
      setConsultationStatus("completed");
      window.dispatchEvent(new Event("ag-badges-refresh"));
      router.push("/ahli-gizi/pasien");
    } catch {
      alert("Gagal terhubung ke server.");
    } finally {
      setCompleting(false);
    }
  };

  // Single atomic PATCH: claims open consultation and emits welcome chat once server-side
  const handleTangani = async () => {
    if (claiming || completing) return;
    setClaiming(true);
    try {
      const updateRes = await apiUpdateConsultation(consultationId, {
        handled_by: "",
      });
      if (!updateRes.ok) {
        alert(updateRes.data?.error || "Gagal mengambil alih konsultasi.");
        await refreshPatientFood();
        return;
      }

      const assignedDoctor = (updateRes.data?.handled_by || myDoctorName || "Ahli Gizi").trim();
      setHandledBy(assignedDoctor);
      setConsultationStatus("active");
      window.dispatchEvent(new Event("ag-badges-refresh"));

      const welcome = updateRes.data?.welcome_message;
      if (welcome?.message) {
        setChatMsgs((prev) => {
          const id = welcome.id || `local-${Date.now()}`;
          if (prev.some((m) => m.id === id)) return prev;
          return [
            ...prev,
            {
              id,
              sender: "nutritionist",
              message: welcome.message,
              sent_at: welcome.sent_at || new Date().toISOString(),
            },
          ];
        });
      }
    } catch {
      alert("Gagal terhubung ke server.");
    } finally {
      setClaiming(false);
    }
  };

  // Calculate BMI safely
  const bmi =
    profile?.weight &&
    profile?.height &&
    profile.weight > 0 &&
    profile.height > 0
      ? (
          profile.weight /
          ((profile.height / 100) * (profile.height / 100))
        ).toFixed(1)
      : null;

  // Today's food summary in WIB (Asia/Jakarta)
  const toWibDate = (d: Date) =>
    d.toLocaleDateString("en-CA", { timeZone: "Asia/Jakarta" });
  const todayWib = toWibDate(new Date());
  const todayFoods = foodHistory.filter((f) => {
    if (!f.recorded_at) return false;
    const parsed = new Date(f.recorded_at);
    return !Number.isNaN(parsed.getTime()) && toWibDate(parsed) === todayWib;
  });
  const todayCal = todayFoods.reduce((sum, f) => sum + (f.calories || 0), 0);
  const todayProtein = todayFoods.reduce((sum, f) => sum + (f.protein || 0), 0);
  const todayCarbs = todayFoods.reduce((sum, f) => sum + (f.carbs || 0), 0);
  const todayFat = todayFoods.reduce((sum, f) => sum + (f.fat || 0), 0);
  const todayFiber = todayFoods.reduce((sum, f) => sum + (f.fiber || 0), 0);
  const todaySugar = todayFoods.reduce((sum, f) => sum + (f.sugar || 0), 0);

  if (loading) {
    return (
      <div className={styles.loadingPage}>
        <div className={styles.spinner} />
        <p>Memuat data pasien...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className={styles.errorPage}>
        <p>{loadError}</p>
        <div className={styles.errorActions}>
          <button
            type="button"
            className={styles.retryBtn}
            onClick={loadDetails}
          >
            Coba Lagi
          </button>
          <Link href="/ahli-gizi/pasien" className={styles.backLinkBtn}>
            Kembali ke Daftar Pasien
          </Link>
        </div>
      </div>
    );
  }

  const chatPlaceholder =
    consultationStatus === "completed"
      ? "Sesi konsultasi telah selesai"
      : consultationStatus === "cancelled"
        ? "Sesi konsultasi telah dibatalkan"
        : "Ketik balasan untuk pasien...";

  const statusText =
    consultationStatus === "completed"
      ? `Sesi selesai${handledBy ? ` · ${handledBy}` : ""}`
      : consultationStatus === "cancelled"
        ? "Sesi dibatalkan"
        : `${liveWsConnected ? "Real-time" : "Terhubung (sinkronisasi berkala)"}${
            handledBy ? ` · Ditangani: ${handledBy}` : ""
          }`;

  return (
    <div className={styles.chatPage}>
      {/* Left: Patient Info Panel */}
      <aside className={styles.infoPanel}>
        <div className={styles.infoPanelHeader}>
          <button
            type="button"
            onClick={handleBack}
            className={styles.backBtn}
          >
            <span
              className={`material-symbols-outlined ${styles.inlineIcon}`}
              aria-hidden="true"
            >
              arrow_back
            </span>
            Kembali
          </button>
          <h2>{profile?.full_name || "Pasien"}</h2>
          {profile?.email && (
            <p className={styles.infoEmail}>{profile.email}</p>
          )}
        </div>

        <div className={styles.tabBar} role="tablist" aria-label="Detail pasien">
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "profile"}
            className={`${styles.tab} ${sidebarTab === "profile" ? styles.tabActive : ""}`}
            onClick={() => setSidebarTab("profile")}
          >
            Profil
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === "food"}
            className={`${styles.tab} ${sidebarTab === "food" ? styles.tabActive : ""}`}
            onClick={() => {
              setSidebarTab("food");
              void refreshPatientFood();
            }}
          >
            Konsumsi
          </button>
        </div>

        <div className={styles.infoContent}>
          {sidebarTab === "profile" && (
            <div className={styles.profileSection}>
              <div className={styles.profileGrid}>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Usia</span>
                  <span className={styles.profileValue}>
                    {profile?.age ? `${profile.age} tahun` : "-"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Berat</span>
                  <span className={styles.profileValue}>
                    {profile?.weight ? `${profile.weight} kg` : "-"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Tinggi</span>
                  <span className={styles.profileValue}>
                    {profile?.height ? `${profile.height} cm` : "-"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>BMI</span>
                  <span className={styles.profileValue}>{bmi ?? "-"}</span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Gender</span>
                  <span className={styles.profileValue}>
                    {profile?.gender === "male"
                      ? "Laki-laki"
                      : profile?.gender === "female"
                        ? "Perempuan"
                        : "-"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Aktivitas</span>
                  <span className={styles.profileValue}>
                    {activityLabels[profile?.activity_level || ""] || "-"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Goal</span>
                  <span className={styles.profileValue}>
                    {goalLabels[profile?.goal || ""] || "-"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Target Kalori</span>
                  <span className={styles.profileValue}>
                    {profile?.daily_calorie_target
                      ? `${Math.round(profile.daily_calorie_target).toLocaleString("id-ID")} kkal`
                      : "-"}
                  </span>
                </div>
              </div>

              {/* Today's Clinical Nutrition Summary */}
              <div className={styles.todaySummary}>
                <div className={styles.todaySummaryHeader}>
                  <h4>Konsumsi Hari Ini</h4>
                  <button
                    type="button"
                    className={styles.refreshInlineBtn}
                    onClick={refreshPatientFood}
                    disabled={refreshingFood}
                  >
                    {refreshingFood ? "Memuat..." : "Segarkan"}
                  </button>
                </div>
                {foodHistoryError ? (
                  <div className={styles.foodErrorBox} role="alert">
                    <span>Data konsumsi gagal dimuat.</span>
                    <button
                      type="button"
                      className={styles.foodRetryBtn}
                      onClick={refreshPatientFood}
                    >
                      Muat Ulang
                    </button>
                  </div>
                ) : (
                  <div className={styles.nutriGrid}>
                    <div className={styles.nutriItem}>
                      <span className={styles.nutriVal}>
                        {Math.round(todayCal)}
                      </span>
                      <span className={styles.nutriLabel}>kkal</span>
                    </div>
                    <div className={styles.nutriItem}>
                      <span className={styles.nutriVal}>
                        {Math.round(todayProtein)}g
                      </span>
                      <span className={styles.nutriLabel}>Protein</span>
                    </div>
                    <div className={styles.nutriItem}>
                      <span className={styles.nutriVal}>
                        {Math.round(todayCarbs)}g
                      </span>
                      <span className={styles.nutriLabel}>Karbo</span>
                    </div>
                    <div className={styles.nutriItem}>
                      <span className={styles.nutriVal}>
                        {Math.round(todayFat)}g
                      </span>
                      <span className={styles.nutriLabel}>Lemak</span>
                    </div>
                    <div className={styles.nutriItem}>
                      <span className={styles.nutriVal}>
                        {Math.round(todayFiber)}g
                      </span>
                      <span className={styles.nutriLabel}>Serat</span>
                    </div>
                    <div className={styles.nutriItem}>
                      <span className={styles.nutriVal}>
                        {Math.round(todaySugar)}g
                      </span>
                      <span className={styles.nutriLabel}>Gula</span>
                    </div>
                  </div>
                )}
              </div>

              <div className={styles.notesSection}>
                <div className={styles.notesHeader}>
                  <label htmlFor="nutritionist-notes" className={styles.notesLabel}>
                    Catatan Ahli Gizi
                  </label>
                  {hasUnsavedNotes && (
                    <span className={styles.notesDirtyBadge}>Belum disimpan</span>
                  )}
                </div>
                <textarea
                  id="nutritionist-notes"
                  value={catatan}
                  onChange={(e) => {
                    setCatatan(e.target.value);
                    if (notesFeedback) setNotesFeedback(null);
                  }}
                  placeholder={
                    isHandledByOther
                      ? `Catatan hanya dapat diubah oleh ${handledBy}`
                      : "Tambahkan catatan khusus untuk pasien ini..."
                  }
                  className={styles.notesInput}
                  rows={3}
                  maxLength={MAX_NUTRITIONIST_NOTES_LENGTH}
                  disabled={isHandledByOther}
                />
                {notesFeedback && (
                  <p
                    role="status"
                    className={
                      notesFeedback.type === "ok"
                        ? styles.notesFeedbackOk
                        : styles.notesFeedbackErr
                    }
                  >
                    {notesFeedback.text}
                  </p>
                )}
                {!isHandledByOther && (
                  <button
                    type="button"
                    className={styles.saveNotesBtn}
                    onClick={handleSaveNotes}
                    disabled={savingCatatan || completing || !hasUnsavedNotes}
                  >
                    {savingCatatan ? "Menyimpan..." : "Simpan Catatan"}
                  </button>
                )}
              </div>

              {!isReadOnly && (
                <button
                  type="button"
                  className={styles.selesaiBtn}
                  onClick={handleSelesai}
                  disabled={completing || savingCatatan || claiming}
                >
                  {completing ? "Menyelesaikan..." : "Tandai Selesai"}
                </button>
              )}
            </div>
          )}

          {sidebarTab === "food" && (
            <div className={styles.foodSection}>
              <div className={styles.todaySummaryHeader}>
                <span className={styles.notesLabel}>Riwayat Makan Terbaru</span>
                <button
                  type="button"
                  className={styles.refreshInlineBtn}
                  onClick={refreshPatientFood}
                  disabled={refreshingFood}
                >
                  {refreshingFood ? "Memuat..." : "Segarkan"}
                </button>
              </div>
              {foodHistoryError ? (
                <div className={styles.foodErrorBox} role="alert">
                  <span>Riwayat konsumsi pasien gagal dimuat dari server.</span>
                  <button
                    type="button"
                    className={styles.foodRetryBtn}
                    onClick={refreshPatientFood}
                  >
                    Muat Ulang
                  </button>
                </div>
              ) : foodHistory.length === 0 ? (
                <p className={styles.emptyFood}>Belum ada data konsumsi.</p>
              ) : (
                <div className={styles.foodList}>
                  {foodHistory.map((f) => (
                    <div key={f.id} className={styles.foodItem}>
                      <div className={styles.foodEmoji} aria-hidden="true">
                        {f.emoji || (
                          <span className="material-symbols-outlined">
                            restaurant
                          </span>
                        )}
                      </div>
                      <div className={styles.foodInfo}>
                        <span className={styles.foodName}>
                          {displayPatientFoodName(f.food_name)}
                        </span>
                        <span className={styles.foodMeta}>
                          {f.calories} kkal · P{f.protein || 0}g · K
                          {f.carbs || 0}g · L{f.fat || 0}g · Serat {f.fiber || 0}g · Gula {f.sugar || 0}g
                        </span>
                        <span className={styles.foodDate}>
                          {formatDateTimeWib(f.recorded_at)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Right: Chat Area */}
      <main className={styles.chatMain}>
        <header className={styles.chatHeader}>
          <div className={styles.chatHeaderLeft}>
            <span className={styles.chatAvatar} aria-hidden="true">
              <span className="material-symbols-outlined">chat</span>
            </span>
            <div>
              <h3>Chat dengan {profile?.full_name || "Pasien"}</h3>
              <span className={styles.wsStatus}>
                <span
                  className={
                    isClosed
                      ? styles.wsDotMuted
                      : liveWsConnected
                        ? styles.wsDotGreen
                        : styles.wsDotRed
                  }
                />
                {statusText}
              </span>
            </div>
          </div>
        </header>

        <div className={styles.chatMessages}>
          {coachMessage.trim() && (
            <div className={styles.referralBox}>
              <div className={styles.referralTitle}>Ringkasan Rujukan Awal</div>
              <p className={styles.referralText}>
                {formatConsultationPreview(coachMessage)}
              </p>
            </div>
          )}

          {chatMsgs.length === 0 && (
            <div className={styles.chatEmpty}>
              <p>Belum ada pesan. Mulai percakapan dengan pasien.</p>
            </div>
          )}

          {chatMsgs.map((msg) => (
            <div
              key={msg.id}
              className={`${styles.msgRow} ${msg.sender === "nutritionist" ? styles.msgRowRight : styles.msgRowLeft}`}
            >
              <div
                className={`${styles.msgBubble} ${msg.sender === "nutritionist" ? styles.msgBubbleRight : styles.msgBubbleLeft}`}
              >
                <p>{msg.message}</p>
                <div className={styles.msgFooter}>
                  <span
                    className={
                      msg.sender === "nutritionist"
                        ? styles.msgTimeRight
                        : styles.msgTimeLeft
                    }
                  >
                    {formatDateTimeWib(msg.sent_at)}
                  </span>
                  {msg.sender === "nutritionist" && !isReadOnly && (
                    <button
                      type="button"
                      className={styles.msgDeleteBtn}
                      onClick={() => handleDeleteMsg(msg.id)}
                      disabled={deletingMsgId === msg.id}
                      aria-label="Hapus pesan"
                      title="Hapus pesan"
                    >
                      <span
                        className={`material-symbols-outlined ${styles.inlineIcon}`}
                        aria-hidden="true"
                      >
                        delete
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>

        {consultationStatus === "waiting" ? (
          <div className={styles.tanganiBar}>
            <button
              type="button"
              onClick={handleTangani}
              className={styles.tanganiBtn}
              disabled={claiming || completing}
            >
              {claiming ? "Mengambil alih..." : "Mulai Tangani Pasien"}
            </button>
          </div>
        ) : isHandledByOther ? (
          <div className={styles.tanganiBar}>
            <p className={styles.readOnlyNotice}>
              Sesi ini sedang ditangani oleh <strong>{handledBy}</strong>. Mode baca-saja aktif.
            </p>
          </div>
        ) : (
          <form className={styles.chatInputBar} onSubmit={handleSend}>
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={chatPlaceholder}
              aria-label="Ketik balasan untuk pasien"
              className={styles.chatInput}
              maxLength={MAX_CONSULTATION_CHAT_LENGTH}
              disabled={chatSending || isClosed}
            />
            <button
              type="submit"
              className={styles.chatSendBtn}
              disabled={chatSending || !chatInput.trim() || isClosed}
            >
              {chatSending ? "..." : "Kirim"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
