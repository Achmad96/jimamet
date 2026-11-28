"use client";

import { useState, useEffect, useCallback, useRef, FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import styles from "./chat.module.css";
import {
  apiGetPatientDetails,
  apiListChat,
  apiSendChat,
  apiDeleteChat,
  apiUpdateConsultation,
  apiGetMe,
  apiGetWsToken,
  getWsConsultationUrl,
} from "@/lib/api";
import { formatFoodLabel } from "@/lib/food-labels";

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
  recorded_at: string;
  emoji?: string;
}

function formatDateShort(iso: string) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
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

export default function ConsultationChatPage() {
  const params = useParams();
  const router = useRouter();
  const consultationId = params.id as string;

  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [foodHistory, setFoodHistory] = useState<FoodRecord[]>([]);
  const [chatMsgs, setChatMsgs] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatSending, setChatSending] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sidebarTab, setSidebarTab] = useState<"profile" | "food">("profile");
  const [consultationStatus, setConsultationStatus] = useState<string>("pending");
  const [catatan, setCatatan] = useState("");
  const [savingCatatan, setSavingCatatan] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);

  // Load patient details
  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const { ok, data } = await apiGetPatientDetails(consultationId);
        if (ok) {
          setProfile(data.profile || null);
          setFoodHistory(data.food_history || []);
          if (data.consultation) {
            let st = data.consultation.status || "pending";
            if (data.consultation.handled_by && st === "pending") {
              st = "active";
            }
            setConsultationStatus(st);
            setCatatan(data.consultation.nutritionist_notes || "");
          }
        }
      } catch (e) {
        console.error("Failed to load patient details", e);
      }
      setLoading(false);
    }
    load();
  }, [consultationId]);

  // Load chat history
  const loadChat = useCallback(async () => {
    const { ok, data } = await apiListChat(consultationId);
    if (ok && Array.isArray(data)) {
      setChatMsgs(data);
    }
  }, [consultationId]);

  useEffect(() => {
    let active = true;
    apiListChat(consultationId).then(({ ok, data }) => {
      if (active && ok && Array.isArray(data)) {
        setChatMsgs(data);
      }
    });
    return () => { active = false; };
  }, [consultationId]);

  // WebSocket with exponential-backoff auto-reconnect
  useEffect(() => {
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const connect = async () => {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
      const wsToken = await apiGetWsToken();
      if (!active) return;
      const ws = new WebSocket(getWsConsultationUrl(consultationId, wsToken));

      ws.onopen = () => {
        attempt = 0;
        if (active) setWsConnected(true);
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
          }
        } catch {}
      };

      ws.onclose = () => {
        if (!active) return;
        setWsConnected(false);
        const delay = Math.min(2000 * Math.pow(2, attempt), 30000);
        attempt += 1;
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        if (active) setWsConnected(false);
      };

      wsRef.current = ws;
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [consultationId]);

  // Fallback polling 4 detik HANYA saat WebSocket terputus
  useEffect(() => {
    if (wsConnected) return;
    const timer = setInterval(() => {
      loadChat();
    }, 4000);
    return () => clearInterval(timer);
  }, [wsConnected, loadChat]);

  // Scroll to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chatMsgs]);

  // Send message
  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || chatSending) return;

    setChatSending(true);
    const text = chatInput.trim();
    setChatInput("");

    try {
      const { ok, data } = await apiSendChat(consultationId, text, "nutritionist");
      if (ok) {
        setChatMsgs((prev) => {
          const id = data?.id || `local-${Date.now()}`;
          if (prev.some((m) => m.id === id)) return prev;
          return [
            ...prev,
            {
              id,
              sender: "nutritionist",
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
    if (!confirm("Hapus pesan ini?")) return;
    const { ok } = await apiDeleteChat(chatId);
    if (ok) await loadChat();
    else alert("Gagal menghapus pesan.");
  };


  const handleSelesai = async () => {
    if (!confirm("Tandai konsultasi ini sebagai selesai?")) return;
    
    // Kirim pesan penutup ke user (server otomatis broadcast ke WebSocket)
    const closingText = "✅ Konsultasi ini telah diselesaikan oleh Ahli Gizi. Terima kasih telah menggunakan layanan NutriCoach! Jaga kesehatan selalu ya. 😊";
    await apiSendChat(consultationId, closingText, "nutritionist");
    
    // Update status menjadi completed
    await apiUpdateConsultation(consultationId, { status: "completed" });
    setConsultationStatus("completed");
    
    router.push("/ahli-gizi/pasien");
  };

  const handleSaveNotes = async () => {
    setSavingCatatan(true);
    const { ok } = await apiUpdateConsultation(consultationId, { nutritionist_notes: catatan });
    setSavingCatatan(false);
    if (ok) {
      alert("Catatan berhasil disimpan!");
    } else {
      alert("Gagal menyimpan catatan.");
    }
  };

  const handleTangani = async () => {
    let nama = "Ahli Gizi";
    try {
      const { ok, data } = await apiGetMe();
      if (ok) {
        nama = data.full_name || data.username || "Ahli Gizi";
      }
    } catch {}
    const updateRes = await apiUpdateConsultation(consultationId, { handled_by: nama.trim() });
    if (!updateRes.ok) {
      alert(updateRes.data?.error || "Gagal mengambil alih konsultasi.");
      return;
    }

    setConsultationStatus("active");

    // Kirim pesan pembuka ke user (server otomatis broadcast ke WebSocket)
    const welcomeText = `Halo! Saya Ahli Gizi ${nama.trim()} yang akan membantu Anda hari ini. Ada keluhan atau pertanyaan apa yang bisa saya bantu?`;
    const { ok, data } = await apiSendChat(consultationId, welcomeText, "nutritionist");

    if (ok) {
      setChatMsgs((prev) => {
        const id = data?.id || `local-${Date.now()}`;
        if (prev.some((m) => m.id === id)) return prev;
        return [
          ...prev,
          {
            id,
            sender: "nutritionist",
            message: data?.message || welcomeText,
            sent_at: data?.sent_at || new Date().toISOString(),
          },
        ];
      });
    }
  };

  // Calculate BMI
  const bmi =
    profile?.weight && profile?.height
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
  const todayProtein = todayFoods.reduce(
    (sum, f) => sum + (f.protein || 0),
    0
  );
  const todayCarbs = todayFoods.reduce((sum, f) => sum + (f.carbs || 0), 0);
  const todayFat = todayFoods.reduce((sum, f) => sum + (f.fat || 0), 0);

  if (loading) {
    return (
      <div className={styles.loadingPage}>
        <div className={styles.spinner} />
        <p>Memuat data pasien...</p>
      </div>
    );
  }

  return (
    <div className={styles.chatPage}>
      {/* ── Left: Patient Info Panel ── */}
      <aside className={styles.infoPanel}>
        <div className={styles.infoPanelHeader}>
          <Link href="/ahli-gizi/pasien" className={styles.backBtn}>
            ← Kembali
          </Link>
          <h2>{profile?.full_name || "Pasien"}</h2>
          <p className={styles.infoEmail}>{profile?.email}</p>
        </div>

        <div className={styles.tabBar}>
          <button
            className={`${styles.tab} ${sidebarTab === "profile" ? styles.tabActive : ""}`}
            onClick={() => setSidebarTab("profile")}
          >
            Profil
          </button>
          <button
            className={`${styles.tab} ${sidebarTab === "food" ? styles.tabActive : ""}`}
            onClick={() => setSidebarTab("food")}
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
                  <span className={styles.profileValue}>{profile?.age ?? "—"} tahun</span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Berat</span>
                  <span className={styles.profileValue}>{profile?.weight ?? "—"} kg</span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Tinggi</span>
                  <span className={styles.profileValue}>{profile?.height ?? "—"} cm</span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>BMI</span>
                  <span className={styles.profileValue}>{bmi ?? "—"}</span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Gender</span>
                  <span className={styles.profileValue}>
                    {profile?.gender === "male" ? "Laki-laki" : profile?.gender === "female" ? "Perempuan" : "—"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Aktivitas</span>
                  <span className={styles.profileValue}>
                    {activityLabels[profile?.activity_level || ""] || "—"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Goal</span>
                  <span className={styles.profileValue}>
                    {goalLabels[profile?.goal || ""] || "—"}
                  </span>
                </div>
                <div className={styles.profileItem}>
                  <span className={styles.profileLabel}>Target Kalori</span>
                  <span className={styles.profileValue}>
                    {profile?.daily_calorie_target ?? "—"} kkal
                  </span>
                </div>
              </div>

              {/* Today's Summary */}
              <div className={styles.todaySummary}>
                <h4>📊 Konsumsi Hari Ini</h4>
                <div className={styles.nutriGrid}>
                  <div className={styles.nutriItem}>
                    <span className={styles.nutriVal}>{Math.round(todayCal)}</span>
                    <span className={styles.nutriLabel}>kkal</span>
                  </div>
                  <div className={styles.nutriItem}>
                    <span className={styles.nutriVal}>{Math.round(todayProtein)}g</span>
                    <span className={styles.nutriLabel}>Protein</span>
                  </div>
                  <div className={styles.nutriItem}>
                    <span className={styles.nutriVal}>{Math.round(todayCarbs)}g</span>
                    <span className={styles.nutriLabel}>Karbo</span>
                  </div>
                  <div className={styles.nutriItem}>
                    <span className={styles.nutriVal}>{Math.round(todayFat)}g</span>
                    <span className={styles.nutriLabel}>Lemak</span>
                  </div>
                </div>
              </div>


              <div className={styles.notesSection} style={{ marginBottom: "20px" }}>
                <h4>📝 Catatan Ahli Gizi</h4>
                <textarea
                  value={catatan}
                  onChange={(e) => setCatatan(e.target.value)}
                  placeholder="Tambahkan catatan khusus untuk pasien ini..."
                  className={styles.notesInput}
                  rows={4}
                />
                <button 
                  className={styles.saveNotesBtn} 
                  onClick={handleSaveNotes}
                  disabled={savingCatatan}
                >
                  {savingCatatan ? "Menyimpan..." : "Simpan Catatan"}
                </button>
              </div>

              {consultationStatus !== "completed" && (
                <button className={styles.selesaiBtn} onClick={handleSelesai}>
                  ✅ Tandai Selesai
                </button>
              )}
            </div>
          )}

          {sidebarTab === "food" && (
            <div className={styles.foodSection}>
              {foodHistory.length === 0 ? (
                <p className={styles.emptyFood}>Belum ada data konsumsi.</p>
              ) : (
                <div className={styles.foodList}>
                  {foodHistory.map((f) => (
                    <div key={f.id} className={styles.foodItem}>
                      <div className={styles.foodEmoji}>{f.emoji || "🍽️"}</div>
                      <div className={styles.foodInfo}>
                        <span className={styles.foodName}>{formatFoodLabel(f.food_name)}</span>
                        <span className={styles.foodMeta}>
                          {f.calories} kkal · P{f.protein || 0}g · K{f.carbs || 0}g · L{f.fat || 0}g
                        </span>
                        <span className={styles.foodDate}>{formatDateShort(f.recorded_at)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* ── Right: Chat Area ── */}
      <main className={styles.chatMain}>
        <header className={styles.chatHeader}>
          <div className={styles.chatHeaderLeft}>
            <span className={styles.chatAvatar}>💬</span>
            <div>
              <h3>Chat dengan {profile?.full_name || "Pasien"}</h3>
              <span className={styles.wsStatus}>
                <span
                  className={
                    wsConnected ? styles.wsDotGreen : styles.wsDotRed
                  }
                />
                {wsConnected ? "Real-time" : "Offline"}
              </span>
            </div>
          </div>
        </header>

        <div className={styles.chatMessages}>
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
                  <span className={styles.msgTime}>{formatDateShort(msg.sent_at)}</span>
                  {msg.sender === "nutritionist" && (
                    <button
                      className={styles.msgDeleteBtn}
                      onClick={() => handleDeleteMsg(msg.id)}
                      title="Hapus pesan"
                    >
                      🗑️
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
          <div ref={chatEndRef} />
        </div>

        {consultationStatus === "pending" ? (
          <div className={styles.chatInputBar} style={{ justifyContent: "center", padding: "20px" }}>
            <button
              onClick={handleTangani}
              style={{
                background: "var(--ag-primary)",
                color: "#fff",
                border: "none",
                padding: "12px 24px",
                borderRadius: "8px",
                fontSize: "15px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Mulai Tangani Pasien
            </button>
          </div>
        ) : (
          <form className={styles.chatInputBar} onSubmit={handleSend}>
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={consultationStatus === "completed" ? "Sesi konsultasi telah selesai" : "Ketik balasan untuk pasien..."}
              className={styles.chatInput}
              disabled={chatSending || consultationStatus === "completed"}
            />
            <button
              type="submit"
              className={styles.chatSendBtn}
              disabled={chatSending || !chatInput.trim() || consultationStatus === "completed"}
            >
              {chatSending ? "..." : "Kirim"}
            </button>
          </form>
        )}
      </main>
    </div>
  );
}
