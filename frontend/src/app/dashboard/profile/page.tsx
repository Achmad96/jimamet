"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import styles from "./profile.module.css";
import { apiGetProfile, apiUpdateProfile, apiDashboardSummary } from "@/lib/api";
import { SkeletonProfile } from "@/components/Skeleton";
import {
  type ProfileFormState,
  EMPTY_PROFILE_FORM,
  ACTIVITY_OPTIONS,
  profileResponseToForm,
  validateProfileForm,
  computeBmi,
  computeEstimatedCalories,
} from "@/components/profile/profileUtils";

const GOAL_OPTIONS = [
  {
    value: "lose",
    label: "Turunkan Berat",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 17 13.5 8.5 8.5 13.5 2 7" />
        <polyline points="16 17 22 17 22 11" />
      </svg>
    ),
    desc: "Defisit 400 kkal/hari",
  },
  {
    value: "maintain",
    label: "Pertahankan",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
        <path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1Z" />
        <path d="M7 21h10" />
        <path d="M12 3v18" />
        <path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2" />
      </svg>
    ),
    desc: "Kalori seimbang",
  },
  {
    value: "gain",
    label: "Naikkan Berat",
    icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
        <polyline points="16 7 22 7 22 13" />
      </svg>
    ),
    desc: "Surplus 400 kkal/hari",
  },
];

export default function ProfilePage() {
  const [profile, setProfile] = useState<ProfileFormState>(EMPTY_PROFILE_FORM);
  const [todayCalories, setTodayCalories] = useState(0);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  const reqIdRef = useRef(0);
  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadData = useCallback(async () => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const [profRes, sumRes] = await Promise.all([apiGetProfile(), apiDashboardSummary()]);
      if (reqId !== reqIdRef.current) return;

      if (profRes.ok && profRes.data) {
        setProfile(profileResponseToForm(profRes.data));
        setProfileLoaded(true);
      } else {
        setProfileLoaded(false);
        setLoadError(
          profRes.data?.error || profRes.data?.message || "Gagal memuat data profil. Periksa koneksi Anda."
        );
      }

      if (sumRes.ok && sumRes.data) {
        setTodayCalories(Number(sumRes.data.total_calories) || 0);
      }
    } catch {
      if (reqId !== reqIdRef.current) return;
      setProfileLoaded(false);
      setLoadError("Tidak dapat terhubung ke server. Periksa koneksi internet Anda.");
    } finally {
      if (reqId === reqIdRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      void loadData();
    });
    return () => {
      cancelAnimationFrame(raf);
      reqIdRef.current += 1;
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
    };
  }, [loadData]);

  const handleChange = (field: keyof ProfileFormState, value: string) => {
    setProfile((prev) => ({ ...prev, [field]: value }));
    setSaved(false);
    setSaveError(null);
  };

  const handleSave = async () => {
    if (!profileLoaded || saving) return;

    const validation = validateProfileForm(profile);
    if ("error" in validation) {
      setSaveError(validation.error);
      return;
    }

    setSaveError(null);
    setSaving(true);
    try {
      const { ok, data } = await apiUpdateProfile(validation.payload);

      if (ok) {
        const updated = data?.data;
        const nextName =
          updated && typeof updated === "object" && typeof updated.full_name === "string"
            ? updated.full_name
            : validation.trimmedName;
        if (updated && typeof updated === "object") {
          setProfile((prev) => profileResponseToForm(updated, prev));
        }
        window.dispatchEvent(new CustomEvent("profile:updated", { detail: { fullName: nextName } }));
        setSaved(true);
        if (savedTimerRef.current) clearTimeout(savedTimerRef.current);
        savedTimerRef.current = setTimeout(() => setSaved(false), 3000);
      } else {
        setSaveError(data?.error || data?.message || "Gagal menyimpan profil. Periksa koneksi Anda.");
      }
    } catch {
      setSaveError("Tidak dapat terhubung ke server saat menyimpan profil.");
    } finally {
      setSaving(false);
    }
  };

  const bmi = computeBmi(profile.weight, profile.height);
  const estimatedCal = computeEstimatedCalories(profile);
  const displayName = profile.fullName.trim() || profile.username || "Pengguna";
  const avatarInitial = displayName.charAt(0).toUpperCase();

  if (loading) return <SkeletonProfile />;

  return (
    <div className={styles.page}>
      <div className={styles.header}>
        <div>
          <h1 className={styles.title}>Kelola Profil</h1>
          <p className={styles.subtitle}>Atur informasi pribadi dan target kesehatan Anda.</p>
        </div>
      </div>

      {loadError && (
        <div className={styles.errorBanner} role="alert">
          <span>{loadError}</span>
          <button type="button" className={styles.retryBtn} onClick={loadData}>
            Coba Lagi
          </button>
        </div>
      )}

      <div className={styles.content}>
        {/* ROW 1: Personal Info & Avatar */}
        <div className={styles.card}>
          <h3 className={styles.cardTitle}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
            Informasi Pribadi
          </h3>
          <div className={styles.fieldGrid}>
            <div className={styles.field}>
              <label htmlFor="profile-fullname">Nama Lengkap</label>
              <input
                id="profile-fullname"
                type="text"
                maxLength={120}
                value={profile.fullName}
                onChange={(e) => handleChange("fullName", e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="profile-email">Email</label>
              <input id="profile-email" type="email" value={profile.email} disabled />
            </div>
            <div className={styles.field}>
              <label htmlFor="profile-username">Username</label>
              <input id="profile-username" type="text" value={profile.username} disabled />
            </div>
            <div className={styles.field}>
              <label htmlFor="profile-age">Usia</label>
              <div className={styles.inputUnit}>
                <input
                  id="profile-age"
                  type="number"
                  min={1}
                  max={150}
                  step={1}
                  value={profile.age}
                  onChange={(e) => handleChange("age", e.target.value)}
                />
                <span>tahun</span>
              </div>
            </div>
          </div>
        </div>

        <div className={styles.avatarCard}>
          <div className={styles.avatarBig}>
            <span>{avatarInitial}</span>
          </div>
          <h3>{displayName}</h3>
          {profile.username && <p>@{profile.username}</p>}
        </div>

        {/* ROW 2: Body Metrics & BMI */}
        <div className={styles.card}>
          <h3 className={styles.cardTitle}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
            Metrik Tubuh
          </h3>
          <div className={styles.fieldGrid}>
            <div className={styles.field}>
              <label htmlFor="profile-weight">Berat Badan</label>
              <div className={styles.inputUnit}>
                <input
                  id="profile-weight"
                  type="number"
                  min={10}
                  max={500}
                  step="0.1"
                  value={profile.weight}
                  onChange={(e) => handleChange("weight", e.target.value)}
                />
                <span>kg</span>
              </div>
            </div>
            <div className={styles.field}>
              <label htmlFor="profile-height">Tinggi Badan</label>
              <div className={styles.inputUnit}>
                <input
                  id="profile-height"
                  type="number"
                  min={40}
                  max={300}
                  step="0.1"
                  value={profile.height}
                  onChange={(e) => handleChange("height", e.target.value)}
                />
                <span>cm</span>
              </div>
            </div>
            <div className={styles.field}>
              <label htmlFor="profile-gender">Jenis Kelamin</label>
              <select
                id="profile-gender"
                value={profile.gender}
                onChange={(e) => handleChange("gender", e.target.value)}
              >
                <option value="male">Laki-laki</option>
                <option value="female">Perempuan</option>
              </select>
            </div>
            <div className={styles.field}>
              <label htmlFor="profile-activity">Tingkat Aktivitas</label>
              <select
                id="profile-activity"
                value={profile.activityLevel}
                onChange={(e) => handleChange("activityLevel", e.target.value)}
              >
                {ACTIVITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className={styles.bmiCard}>
          <h4>Indeks Massa Tubuh (BMI)</h4>
          <div className={styles.bmiValue} style={{ color: bmi.category.color }}>
            {bmi.display}
          </div>
          <span className={styles.bmiLabel} style={{ background: `${bmi.category.color}18`, color: bmi.category.color }}>
            {bmi.category.label}
          </span>
          <div className={styles.bmiScale}>
            <div className={styles.bmiBar}>
              {bmi.percent !== null && (
                <div className={styles.bmiIndicator} style={{ left: `${bmi.percent}%` }} />
              )}
            </div>
            <div className={styles.bmiLabels}>
              <span>15</span><span>18.5</span><span>25</span><span>30</span><span>40</span>
            </div>
          </div>
        </div>

        {/* ROW 3: Goals & Calorie Target */}
        <div className={styles.card}>
          <h3 className={styles.cardTitle}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><circle cx="12" cy="12" r="6" /><circle cx="12" cy="12" r="2" /></svg>
            Target Kesehatan
          </h3>
          <div className={styles.goalOptions}>
            {GOAL_OPTIONS.map((g) => (
              <button
                key={g.value}
                type="button"
                aria-pressed={profile.goal === g.value}
                className={`${styles.goalCard} ${profile.goal === g.value ? styles.goalCardActive : ""}`}
                onClick={() => handleChange("goal", g.value)}
              >
                <span className={styles.goalIcon}>{g.icon}</span>
                <span className={styles.goalLabel}>{g.label}</span>
                <span className={styles.goalDesc}>{g.desc}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={styles.calorieCard}>
          <h4>Target Kalori Harian</h4>
          <div className={styles.calorieValue}>
            <span style={{ fontSize: "0.7em", color: "var(--on-surface-variant)" }}>
              {Math.round(todayCalories).toLocaleString("id-ID")} /{" "}
            </span>
            {estimatedCal !== null ? estimatedCal.toLocaleString("id-ID") : "-"}
          </div>
          <span className={styles.calorieUnit}>kkal / hari</span>
          <p className={styles.calorieNote}>
            Berdasarkan metrik tubuh, tingkat aktivitas, dan target kesehatan Anda.
          </p>
        </div>

        {/* Save Button Row */}
        <div className={styles.saveBar}>
          {saveError && (
            <span className={styles.saveError} role="alert">
              {saveError}
            </span>
          )}
          <button
            type="button"
            onClick={handleSave}
            className={styles.saveBtn}
            disabled={saving || !profileLoaded}
          >
            {saving ? "Menyimpan..." : saved ? "✓ Tersimpan!" : "Simpan Perubahan"}
          </button>
        </div>
      </div>
    </div>
  );
}
