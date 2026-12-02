import type { ComponentProps } from 'react';
import type { Feather } from '@expo/vector-icons';
import Colors from '@/constants/Colors';

export function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export interface ProfileForm {
  fullName: string;
  username: string;
  email: string;
  age: string;
  weight: string;
  height: string;
  gender: string;
  activityLevel: string;
  goal: string;
}

type FeatherIconName = ComponentProps<typeof Feather>['name'];

export const EMPTY_FORM: ProfileForm = {
  fullName: '',
  username: '',
  email: '',
  age: '',
  weight: '',
  height: '',
  gender: 'male',
  activityLevel: 'moderate',
  goal: 'maintain',
};

const MIN_SAFE_CALORIES = 1200;

export const ACTIVITY_OPTIONS = [
  { key: 'sedentary', label: 'Tidak aktif (banyak duduk)' },
  { key: 'light', label: 'Ringan (1-3x olahraga/minggu)' },
  { key: 'moderate', label: 'Sedang (3-5x olahraga/minggu)' },
  { key: 'active', label: 'Aktif (6-7x olahraga/minggu)' },
  { key: 'veryActive', label: 'Sangat Aktif (pekerja fisik/atlet)' },
] as const;

export const GOAL_OPTIONS: ReadonlyArray<{
  key: string;
  label: string;
  desc: string;
  icon: FeatherIconName;
}> = [
  { key: 'lose', label: 'Turunkan Berat', desc: 'Defisit 400 kkal/hari', icon: 'trending-down' },
  { key: 'maintain', label: 'Pertahankan', desc: 'Kalori seimbang', icon: 'minus' },
  { key: 'gain', label: 'Naikkan Berat', desc: 'Surplus 400 kkal/hari', icon: 'trending-up' },
];

const ACTIVITY_FACTORS: Record<string, number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  veryActive: 1.9,
};

function parseNumeric(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return NaN;
  return Number(cleaned);
}

function metricToInput(val: unknown): string {
  if (val == null) return '';
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? String(val) : '';
}

export function profileResponseToForm(
  data: Record<string, unknown>,
  prev?: ProfileForm
): ProfileForm {
  const base = prev || EMPTY_FORM;
  return {
    fullName: typeof data.full_name === 'string' ? data.full_name : base.fullName,
    username: typeof data.username === 'string' ? data.username : base.username,
    email: typeof data.email === 'string' ? data.email : base.email,
    age: 'age' in data ? metricToInput(data.age) : base.age,
    weight: 'weight' in data ? metricToInput(data.weight) : base.weight,
    height: 'height' in data ? metricToInput(data.height) : base.height,
    gender: typeof data.gender === 'string' && data.gender ? data.gender : base.gender,
    activityLevel:
      typeof data.activity_level === 'string' && data.activity_level
        ? data.activity_level
        : base.activityLevel,
    goal: typeof data.goal === 'string' && data.goal ? data.goal : base.goal,
  };
}

export function validateProfileForm(
  form: ProfileForm
): { error: string } | { payload: Record<string, unknown> } {
  const trimmedName = form.fullName.trim();
  if (!trimmedName) {
    return { error: 'Nama lengkap tidak boleh kosong.' };
  }

  let ageVal: number | null = null;
  if (form.age.trim() !== '') {
    const n = parseNumeric(form.age);
    if (!Number.isInteger(n) || n < 1 || n > 150) {
      return { error: 'Usia harus berupa bilangan bulat antara 1 sampai 150 tahun.' };
    }
    ageVal = n;
  }

  let weightVal: number | null = null;
  if (form.weight.trim() !== '') {
    const n = parseNumeric(form.weight);
    if (!Number.isFinite(n) || n < 10 || n > 500) {
      return { error: 'Berat badan harus antara 10 sampai 500 kg.' };
    }
    weightVal = round1(n);
  }

  let heightVal: number | null = null;
  if (form.height.trim() !== '') {
    const n = parseNumeric(form.height);
    if (!Number.isFinite(n) || n < 40 || n > 300) {
      return { error: 'Tinggi badan harus antara 40 sampai 300 cm.' };
    }
    heightVal = round1(n);
  }

  return {
    payload: {
      full_name: trimmedName,
      age: ageVal,
      weight: weightVal,
      height: heightVal,
      gender: form.gender,
      activity_level: form.activityLevel,
      goal: form.goal,
    },
  };
}

export interface BmiResult {
  display: string;
  percent: number | null;
  category: { label: string; color: string };
}

export function computeBmi(weight: string, height: string): BmiResult {
  const w = parseNumeric(weight);
  const h = parseNumeric(height);
  const raw = Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? w / ((h / 100) ** 2) : NaN;
  const value = Number.isFinite(raw) ? raw : null;

  if (value === null) {
    return {
      display: '-',
      percent: null,
      category: { label: '-', color: Colors.textMuted },
    };
  }

  const category =
    value < 18.5
      ? { label: 'Kurus', color: Colors.info }
      : value < 25
        ? { label: 'Normal', color: Colors.primary }
        : value < 30
          ? { label: 'Overweight', color: Colors.warning }
          : { label: 'Obesitas', color: Colors.error };

  return {
    display: value.toFixed(1),
    percent: Math.min(Math.max(((value - 15) / 25) * 100, 0), 100),
    category,
  };
}

export function computeEstimatedCalories(
  form: Pick<ProfileForm, 'weight' | 'height' | 'age' | 'gender' | 'activityLevel' | 'goal'>
): number | null {
  const w = parseNumeric(form.weight);
  const h = parseNumeric(form.height);
  const a = parseNumeric(form.age);
  if (!Number.isFinite(w) || !Number.isFinite(h) || !Number.isFinite(a) || w <= 0 || h <= 0 || a <= 0) {
    return null;
  }

  const bmr =
    form.gender === 'male'
      ? 10 * w + 6.25 * h - 5 * a + 5
      : 10 * w + 6.25 * h - 5 * a - 161;
  let tdee = bmr * (ACTIVITY_FACTORS[form.activityLevel] || 1.55);
  if (form.goal === 'lose') tdee -= 400;
  else if (form.goal === 'gain') tdee += 400;

  return Math.max(MIN_SAFE_CALORIES, Math.round(tdee));
}
