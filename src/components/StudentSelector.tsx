"use client";

import { Check, ChevronDown, Search, User, X } from "lucide-react";
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { normalizeName } from "@/lib/types";

interface StudentSelectorProps {
  value: string;
  activeStudent: string;
  students: string[];
  disabled?: boolean;
  onChange: (value: string) => void;
  onSubmit: (student: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "СТ";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function StudentSelector({
  value,
  activeStudent,
  students,
  disabled = false,
  onChange,
  onSubmit,
}: StudentSelectorProps) {
  const [open, setOpen] = useState(false);
  const [isFiltering, setIsFiltering] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const normalizedQuery = normalizeName(value);
  const normalizedActive = normalizeName(activeStudent);

  const filteredStudents = useMemo(() => {
    if (!isFiltering || !normalizedQuery) return students;
    return students.filter((s) => normalizeName(s).includes(normalizedQuery));
  }, [students, isFiltering, normalizedQuery]);

  const showCustomOption = useMemo(() => {
    const trimmed = value.trim();
    if (!isFiltering || trimmed.length < 3) return false;
    return !students.some((s) => normalizeName(s) === normalizedQuery);
  }, [value, isFiltering, students, normalizedQuery]);

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
        setIsFiltering(false);
        if (value.trim().length === 0) {
          onChange(activeStudent);
        }
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [value, activeStudent, onChange]);

  const selectStudent = (student: string) => {
    const clean = student.trim();
    if (!clean) return;
    onChange(clean);
    setOpen(false);
    setIsFiltering(false);
    setHighlightedIdx(-1);
    onSubmit(clean);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setHighlightedIdx(0);
        return;
      }
      setHighlightedIdx((prev) =>
        Math.min(prev + 1, filteredStudents.length - 1)
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIdx((prev) => Math.max(prev - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (
        open &&
        highlightedIdx >= 0 &&
        highlightedIdx < filteredStudents.length
      ) {
        selectStudent(filteredStudents[highlightedIdx]);
      } else if (value.trim().length > 0) {
        selectStudent(value);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      setIsFiltering(false);
      if (value.trim().length === 0) {
        onChange(activeStudent);
      }
      inputRef.current?.blur();
    }
  };

  useEffect(() => {
    if (!open || highlightedIdx < 0 || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLElement>(
      `[data-option-idx="${highlightedIdx}"]`
    );
    item?.scrollIntoView({ block: "nearest" });
  }, [highlightedIdx, open]);

  return (
    <div ref={containerRef} className="relative w-full sm:w-[340px] md:w-[365px]">
      <div
        className={`group flex h-11 items-center gap-2.5 rounded-xl border bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all ${
          open
            ? "border-blue-500 ring-4 ring-blue-500/12"
            : "border-slate-200/90 hover:border-slate-300"
        } ${disabled ? "pointer-events-none opacity-65" : ""}`}
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-[11px] font-semibold tracking-tight text-blue-700">
          {getInitials(value || activeStudent)}
        </span>

        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls="student-group-listbox"
          aria-label="ФИО студента"
          disabled={disabled}
          value={value}
          placeholder="Выберите или введите полное ФИО…"
          onFocus={() => {
            setOpen(true);
            setIsFiltering(false);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setIsFiltering(true);
            setHighlightedIdx(0);
          }}
          onKeyDown={handleKeyDown}
          className="w-full min-w-0 bg-transparent text-[14px] font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:outline-none"
        />

        {open && value.length > 0 && (
          <button
            type="button"
            tabIndex={-1}
            title="Очистить для поиска"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange("");
              setIsFiltering(true);
              setOpen(true);
              setHighlightedIdx(0);
              inputRef.current?.focus();
            }}
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}

        <button
          type="button"
          tabIndex={-1}
          aria-label="Открыть список группы Б05-621"
          disabled={disabled}
          onMouseDown={(e) => {
            e.preventDefault();
            if (open) {
              setOpen(false);
              setIsFiltering(false);
              if (value.trim().length === 0) onChange(activeStudent);
            } else {
              setOpen(true);
              setIsFiltering(false);
              inputRef.current?.focus();
            }
          }}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
        >
          <ChevronDown
            className={`h-4 w-4 transition-transform duration-150 ${
              open ? "rotate-180 text-blue-600" : ""
            }`}
          />
        </button>
      </div>

      {open && (
        <div className="animate-fade-in absolute right-0 left-0 z-50 mt-2 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_16px_40px_-12px_rgba(15,23,42,0.16)]">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-3.5 py-2 text-[11px] font-medium text-slate-500">
            <span className="flex items-center gap-1.5">
              <Search className="h-3 w-3 text-slate-400" />
              Группа Б05-621 · {filteredStudents.length} из {students.length}
            </span>
            <span className="text-slate-400">или введите ФИО</span>
          </div>

          <div
            id="student-group-listbox"
            role="listbox"
            ref={listRef}
            className="max-h-72 overflow-y-auto p-1.5"
          >
            {showCustomOption && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectStudent(value);
                }}
                className="mb-1 flex w-full items-center gap-2.5 rounded-xl bg-blue-50/80 px-3 py-2 text-left text-[13.5px] font-medium text-blue-700 transition-colors hover:bg-blue-100/80"
              >
                <User className="h-4 w-4 shrink-0 text-blue-600" />
                <span className="truncate">
                  Проверить «{value.trim()}»
                </span>
              </button>
            )}

            {filteredStudents.length > 0 ? (
              filteredStudents.map((student, idx) => {
                const isSelected = normalizeName(student) === normalizedActive;
                const isHighlighted = idx === highlightedIdx;
                return (
                  <button
                    key={student}
                    type="button"
                    data-option-idx={idx}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectStudent(student);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13.5px] transition-colors ${
                      isSelected
                        ? "bg-blue-50 font-semibold text-blue-800"
                        : isHighlighted
                        ? "bg-slate-100/90 text-slate-900"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span className="truncate">{student}</span>
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-blue-600" />
                    )}
                  </button>
                );
              })
            ) : (
              <div className="px-3 py-5 text-center text-[13px] text-slate-500">
                {students.length === 0
                  ? "Список Б05-621 загружается из ведомости линейной алгебры."
                  : "В списке Б05-621 совпадений нет — нажмите Enter для поиска по введённому ФИО."}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
