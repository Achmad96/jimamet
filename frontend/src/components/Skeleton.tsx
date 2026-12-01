"use client";

/**
 * Skeleton loading components that mirror actual page layouts.
 * Uses pure CSS Modules matching each page's layout classes.
 */

import type { CSSProperties } from "react";
import dashStyles from "@/app/dashboard/dashboard.module.css";
import histStyles from "@/app/dashboard/history/history.module.css";
import profStyles from "@/app/dashboard/profile/profile.module.css";
import sk from "./Skeleton.module.css";

interface LineProps {
  w?: number | string;
  h: number | string;
  r?: number | string;
  className?: string;
  style?: CSSProperties;
}

function SkeletonLine({ w, h, r, className = "", style }: LineProps) {
  return (
    <div
      className={`${sk.line} ${className}`.trim()}
      style={{ width: w, height: h, ...(r !== undefined ? { borderRadius: r } : {}), ...style }}
    />
  );
}

function SkeletonCircle({ size }: { size: number }) {
  return <div className={sk.circle} style={{ width: size, height: size }} />;
}

export function SkeletonDashboard() {
  return (
    <div className={dashStyles.dashboard}>
      <div className={dashStyles.header}>
        <div className={sk.stackSm}>
          <SkeletonLine w={256} h={32} />
          <SkeletonLine w={288} h={16} />
        </div>
        <div>
          <SkeletonLine w={192} h={36} r={9999} />
        </div>
      </div>

      <div className={dashStyles.statCards}>
        {[...Array(4)].map((_, i) => (
          <div key={i} className={dashStyles.statCard}>
            <SkeletonLine w={44} h={44} r={8} />
            <div className={dashStyles.statInfo}>
              <SkeletonLine w={96} h={12} />
              <SkeletonLine w={80} h={28} />
              <SkeletonLine w={64} h={12} />
            </div>
            <div className={dashStyles.statProgress}>
              <SkeletonLine w="33%" h="100%" r={9999} />
            </div>
          </div>
        ))}
      </div>

      <div className={dashStyles.chartsRow}>
        <div className={dashStyles.chartCard}>
          <div className={dashStyles.chartHeader}>
            <SkeletonLine w={208} h={20} />
          </div>
          <div className={sk.barRow}>
            {[40, 65, 50, 80, 55, 70, 45].map((h, i) => (
              <SkeletonLine key={i} h={`${h}%`} className={sk.barCol} />
            ))}
          </div>
        </div>
        <div className={dashStyles.chartCard}>
          <div className={dashStyles.chartHeader}>
            <SkeletonLine w={176} h={20} />
          </div>
          <div className={dashStyles.donutWrapper}>
            <SkeletonCircle size={128} />
            <div className={sk.stackMd}>
              {[...Array(3)].map((_, i) => (
                <div key={i} className={sk.rowSm}>
                  <SkeletonLine w={10} h={10} r={2} />
                  <SkeletonLine w={64} h={12} />
                  <SkeletonLine w={32} h={12} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className={dashStyles.bottomRow}>
        <div className={dashStyles.mealsCard}>
          <div className={dashStyles.chartHeader}>
            <div className={sk.stackXs}>
              <SkeletonLine w={176} h={20} />
              <SkeletonLine w={112} h={12} />
            </div>
            <SkeletonLine w={80} h={32} r={8} />
          </div>
          <div className={dashStyles.mealsList}>
            {[...Array(3)].map((_, i) => (
              <div key={i} className={dashStyles.mealItem}>
                <SkeletonLine w={44} h={44} r={8} className={sk.shrink0} />
                <div className={`${dashStyles.mealInfo} ${sk.stackXs}`}>
                  <SkeletonLine w={144} h={16} />
                  <SkeletonLine w={80} h={12} />
                </div>
                <SkeletonLine w={64} h={16} className={sk.shrink0} />
              </div>
            ))}
          </div>
        </div>

        <div className={dashStyles.macroCard}>
          <div className={dashStyles.chartHeader}>
            <SkeletonLine w={176} h={20} />
          </div>
          <div className={dashStyles.macroList}>
            {[...Array(4)].map((_, i) => (
              <div key={i} className={dashStyles.macroItem}>
                <div className={dashStyles.macroTop}>
                  <SkeletonLine w={80} h={16} />
                  <SkeletonLine w={96} h={16} />
                </div>
                <div className={dashStyles.macroTrack}>
                  <SkeletonLine w={`${30 + i * 15}%`} h="100%" r={9999} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function SkeletonProfile() {
  return (
    <div className={profStyles.page}>
      <div className={profStyles.header}>
        <div className={sk.stackXs}>
          <SkeletonLine w={144} h={28} />
          <SkeletonLine w={256} h={16} />
        </div>
      </div>

      <div className={profStyles.content}>
        <div className={profStyles.card}>
          <div className={sk.rowMd}>
            <SkeletonLine w={18} h={18} r={4} />
            <SkeletonLine w={128} h={16} />
          </div>
          <div className={profStyles.fieldGrid}>
            {[...Array(4)].map((_, i) => (
              <div key={i} className={profStyles.field}>
                <SkeletonLine w={96} h={12} />
                <SkeletonLine w="100%" h={44} r={8} />
              </div>
            ))}
          </div>
        </div>

        <div className={profStyles.avatarCard}>
          <SkeletonCircle size={80} />
          <SkeletonLine w={128} h={20} className={sk.mtSm} />
          <SkeletonLine w={96} h={12} />
        </div>

        <div className={profStyles.card}>
          <div className={sk.rowMd}>
            <SkeletonLine w={18} h={18} r={4} />
            <SkeletonLine w={96} h={16} />
          </div>
          <div className={profStyles.fieldGrid}>
            {[...Array(4)].map((_, i) => (
              <div key={i} className={profStyles.field}>
                <SkeletonLine w={80} h={12} />
                <SkeletonLine w="100%" h={44} r={8} />
              </div>
            ))}
          </div>
        </div>

        <div className={profStyles.bmiCard}>
          <SkeletonLine w={144} h={16} />
          <SkeletonLine w={80} h={48} />
          <SkeletonLine w={96} h={24} r={9999} />
          <div className={sk.bmiTrackWrap}>
            <SkeletonLine w="100%" h={8} r={9999} />
            <div className={sk.bmiTicks}>
              {[...Array(5)].map((_, i) => (
                <SkeletonLine key={i} w={16} h={8} />
              ))}
            </div>
          </div>
        </div>

        <div className={profStyles.card}>
          <div className={sk.rowMd}>
            <SkeletonLine w={18} h={18} r={4} />
            <SkeletonLine w={128} h={16} />
          </div>
          <div className={profStyles.goalOptions}>
            {[...Array(3)].map((_, i) => (
              <div key={i} className={profStyles.goalCard}>
                <SkeletonLine w={28} h={28} r={4} />
                <SkeletonLine w={96} h={16} />
                <SkeletonLine w={80} h={12} />
              </div>
            ))}
          </div>
        </div>

        <div className={profStyles.calorieCard}>
          <SkeletonLine w={128} h={16} />
          <SkeletonLine w={96} h={40} />
          <SkeletonLine w={64} h={12} />
          <SkeletonLine w={192} h={12} className={sk.mtSm} />
        </div>

        <div className={profStyles.saveBar}>
          <SkeletonLine w={160} h={44} r={8} />
        </div>
      </div>
    </div>
  );
}

export function SkeletonHistory() {
  return (
    <div className={histStyles.page}>
      <div className={histStyles.header}>
        <div className={sk.stackXs}>
          <SkeletonLine w={160} h={28} />
          <SkeletonLine w={224} h={16} />
        </div>
      </div>

      <div className={histStyles.summaryCards}>
        {[...Array(4)].map((_, i) => (
          <div key={i} className={histStyles.summaryCard}>
            <SkeletonLine w={64} h={12} className={sk.mxAuto} />
            <SkeletonLine w={64} h={28} className={sk.mxAuto} />
            <SkeletonLine w={40} h={10} className={sk.mxAuto} />
          </div>
        ))}
      </div>

      <div className={histStyles.toolbar}>
        <div className={sk.tabsBox}>
          <SkeletonLine w={64} h={32} r={4} />
          <SkeletonLine w={64} h={32} r={4} />
          <SkeletonLine w={64} h={32} r={4} />
        </div>
        <SkeletonLine w={260} h={40} r={9999} />
      </div>

      <div className={histStyles.historyList}>
        {[...Array(2)].map((_, gi) => (
          <div key={gi} className={histStyles.dateGroup}>
            <div className={histStyles.dateHeader}>
              <SkeletonLine w={128} h={16} />
              <SkeletonLine w={80} h={12} />
            </div>
            <div className={histStyles.mealsTable}>
              {[...Array(3)].map((_, i) => (
                <div key={i} className={histStyles.mealRow}>
                  <SkeletonLine w={44} h={44} r={8} className={sk.shrink0} />
                  <div className={`${histStyles.mealInfo} ${sk.stackXs}`}>
                    <SkeletonLine w={144} h={16} />
                    <SkeletonLine w={64} h={12} />
                  </div>
                  <div className={sk.pillsRow}>
                    <SkeletonLine w={48} h={20} r={9999} />
                    <SkeletonLine w={48} h={20} r={9999} />
                    <SkeletonLine w={48} h={20} r={9999} />
                  </div>
                  <SkeletonLine w={64} h={16} className={sk.shrink0} />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SkeletonLayout() {
  return (
    <div className={sk.layoutCenter}>
      <div className={sk.layoutStack}>
        <div className={sk.spinner} />
        <SkeletonLine w={96} h={16} />
      </div>
    </div>
  );
}
