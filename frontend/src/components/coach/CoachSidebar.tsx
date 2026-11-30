"use client";

import styles from "@/app/dashboard/coach/coach.module.css";
import {
  CoachSession,
  Consultation,
  ViewMode,
  formatConsultationPreview,
  formatRelativeTime,
  getConsultationStatusMeta,
} from "./types";

interface CoachSidebarProps {
  open: boolean;
  viewMode: ViewMode;
  sessions: CoachSession[];
  activeSession: string | null;
  deletingSessionId: string | null;
  consultations: Consultation[];
  activeConsultation: string | null;
  deletingConsultationId: string | null;
  onClose: () => void;
  onNewSession: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onRefreshConsultations: () => void;
  onSelectConsultation: (id: string) => void;
  onDeleteConsultation: (id: string) => void;
}

export function CoachSidebar({
  open,
  viewMode,
  sessions,
  activeSession,
  deletingSessionId,
  consultations,
  activeConsultation,
  deletingConsultationId,
  onClose,
  onNewSession,
  onSelectSession,
  onDeleteSession,
  onRefreshConsultations,
  onSelectConsultation,
  onDeleteConsultation,
}: CoachSidebarProps) {
  return (
    <>
      {open && <div className={styles.sidebarOverlay} onClick={onClose} aria-hidden="true" />}
      <aside className={`${styles.sidebar} ${open ? styles.sidebarOpen : ""}`}>
        <div className={styles.sidebarHeader}>
          <h2>NutriCoach AI</h2>
          <button type="button" className={styles.newSessionBtn} onClick={onNewSession}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Sesi Baru
          </button>
        </div>

        <div className={styles.sessionList}>
          {sessions.length === 0 ? (
            <div className={styles.emptySidebar}>Belum ada sesi AI</div>
          ) : (
            sessions.map((s) => {
              const isActive = viewMode === "coach" && activeSession === s.id;
              const isDeleting = deletingSessionId === s.id;
              return (
                <div
                  key={s.id}
                  className={`${styles.sessionItem} ${isActive ? styles.activeSession : ""}`}
                >
                  <button
                    type="button"
                    className={styles.sessionSelectBtn}
                    onClick={() => onSelectSession(s.id)}
                    disabled={isDeleting}
                  >
                    <div className={styles.sessionTitle}>{s.title || "Sesi NutriCoach"}</div>
                    <div className={styles.sessionTime}>{formatRelativeTime(s.updated_at || s.created_at)}</div>
                  </button>
                  <button
                    type="button"
                    className={styles.deleteSessionBtn}
                    onClick={() => onDeleteSession(s.id)}
                    disabled={deletingSessionId !== null}
                    title="Hapus sesi"
                    aria-label={`Hapus sesi ${s.title || "Sesi NutriCoach"}`}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <polyline points="3 6 5 6 21 6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className={styles.sidebarDivider}>
          <button
            type="button"
            className={styles.sidebarDividerBtn}
            onClick={onRefreshConsultations}
            title="Segarkan daftar konsultasi"
          >
            <span>Konsultasi Ahli Gizi ({consultations.length})</span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <polyline points="23 4 23 10 17 10" />
              <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
            </svg>
          </button>
        </div>

        <div className={styles.sessionList}>
          {consultations.length === 0 ? (
            <div className={styles.emptySidebar}>Belum ada konsultasi</div>
          ) : (
            consultations.map((c) => {
              const st = getConsultationStatusMeta(c);
              const isActive = viewMode === "consultation" && activeConsultation === c.id;
              const isDeleting = deletingConsultationId === c.id;
              const label = c.handled_by || formatConsultationPreview(c.coach_message);
              return (
                <div
                  key={c.id}
                  className={`${styles.sessionItem} ${isActive ? styles.activeSession : ""}`}
                >
                  <button
                    type="button"
                    className={styles.sessionSelectBtn}
                    onClick={() => onSelectConsultation(c.id)}
                    disabled={isDeleting}
                  >
                    <div className={styles.sessionTitleRow}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={st.color} strokeWidth="2" aria-hidden="true">
                        <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                        <circle cx="8.5" cy="7" r="4" />
                        <polyline points="17 11 19 13 23 9" />
                      </svg>
                      <span className={styles.sessionTitle}>{label}</span>
                    </div>
                    <div className={styles.sessionTime}>
                      <span className={styles.statusBadge} style={{ color: st.color }}>
                        {st.label}
                      </span>
                      {" | "}
                      {formatRelativeTime(c.created_at)}
                    </div>
                  </button>
                  {st.isClosed && (
                    <button
                      type="button"
                      className={styles.deleteSessionBtn}
                      onClick={() => onDeleteConsultation(c.id)}
                      disabled={deletingConsultationId !== null}
                      title="Hapus riwayat konsultasi"
                      aria-label={`Hapus konsultasi ${label}`}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                        <polyline points="3 6 5 6 21 6" />
                        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      </svg>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </aside>
    </>
  );
}
