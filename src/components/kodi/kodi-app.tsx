import { useEffect, useMemo, useState } from "react";
import { MessageCircle, QrCode, Send, Swords, Users } from "lucide-react";
import { BattlePlay, RpgPanel } from "@/components/kodi/rpg-panel";
import { answerLocal } from "@/lib/kodi/faq";
import { makeRef, money, pesosToCents, sourceLabel, stageFor, totals, waLink, whenLabel, type Direction, type Source } from "@/lib/kodi/logic";
import { PETS, petById, type SpeciesId, type TypeId } from "@/lib/kodi/pets";
import { clearPeyKey, createCodiQr, peySession, savePeyKey, signDemoCharge, syncCodiCharge, sendCodiPush, verifyDemoCharge } from "@/lib/kodi/server";
import { type BattleReport } from "@/lib/kodi/rpg";
import { readPendingCharge, readSessionDemo, useKodi, writePendingCharge, writeSessionDemo, type ReceiveInput } from "@/lib/kodi/store";

export function KodiApp() {
  return null;
}
