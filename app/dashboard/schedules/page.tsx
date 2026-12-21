"use client";

import React, { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import {
  collection,
  getDocs,
  getDoc,
  doc,
  setDoc,
  updateDoc,
  runTransaction,
  deleteField,
  query,
  orderBy,
  where,
  serverTimestamp,
  onSnapshot,
  arrayUnion,
  arrayRemove,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { auditCreate, auditUpdate } from "@/lib/audit";
import {
  Calendar as CalendarIcon,
  Plus,
  Search,
  Edit2,
  CheckCircle2,
  Clock,
  Music,
  Users,
  X,
  Bell,
  MapPin,
  Sliders,
  Monitor,
  Share2,
  Camera,
  Video,
  ShieldAlert,
  AlertTriangle,
  Mic2,
  Trash2,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  User as UserIcon,
  Youtube,
  ExternalLink,
  FileText,
  Info,
  Copy,
  Check,
  Volume2,
  Sparkles,
  Tag,
  Building2,
  Globe,
  Play,
  Headphones,
} from "lucide-react";
import { BallerinaIcon } from "@/components/BallerinaIcon";
import { cn } from "@/lib/utils";
import { useNotifications } from "@/hooks/useNotifications";
import { detectAllScheduleConflicts } from "@/lib/scheduleConflicts";
import { ScheduleConflictBadge } from "@/components/ScheduleConflictBadge";
import { WorshipRoleBadges } from "@/components/WorshipRoleBadge";

function getYoutubeId(url?: string): string | null {
  if (!url) return null;
  const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|&v=)([^#&?]*).*/;
  const match = url.match(regExp);
  return match && match[2].length === 11 ? match[2] : null;
}

interface Schedule {
  id: string;
  date: string;
  churchId: string;
  bandId?: string; // Added bandId
  serviceId?: string;
  songs: string[];
  members: string[];
  locationType?: "internal" | "external";
  locationName?: string;
  ministry?: "worship" | "multimedia" | "dance";
  profileId?: string; // Saved profileId for scale
  roles?: {
    mainMinister?: string;
    drummer?: string;
    bassist?: string;
    keyboardist?: string;
    acousticGuitarist?: string;
    electricGuitarist?: string;
    baritone?: string;
    contralto?: string;
    soprano?: string;
    mezzoSoprano?: string;
    audioTech?: string;
    projectionOperator?: string;
    mediaCreator?: string;
    socialMediaManager?: string;
    // Multimedia roles
    audioOperators?: string[];
    pcOperators?: string[];
    socialMediaOperators?: string[];
    photographyOperators?: string[];
    cameraOperators?: string[];
    // Dance roles
    danceLeader?: string[];
    dancers?: string[];
    choreographer?: string[];
    choreographers?: string[];
    costume?: string[];
    costumeManagers?: string[];
    rehearsalDirector?: string[];
    rehearsalDirectors?: string[];
    [key: string]: any;
  };
  notes?: string;
  multimediaNotes?: string;
  danceNotes?: string;
  choreography?: string;
  costume?: string;
  danceProfileId?: string;
  createdAt?: any;
  createdBy?: string;
  updatedAt?: any;
  updatedBy?: string;
  rehearsalDate?: string;
  rehearsalTime?: string;
  playlist?: string[];
}

interface Church {
  id: string;
  name: string;
}

interface ServiceType {
  id: string;
  churchId: string;
  name: string;
  dayOfWeek: string;
  status?: "active" | "inactive";
}

interface Song {
  id: string;
  title: string;
  artist: string;
  bpm?: string;
  key?: string;
  sheet?: string;
  link?: string;
  timeSignature?: string;
  tags?: string[];
  observations?: string;
  ownerId?: string;
  createdBy?: string;
  createdAt?: any;
}

interface Band {
  id: string;
  name: string;
  churchId: string;
  leaderId?: string;
  memberIds?: string[];
}

interface Member {
  uid: string;
  name: string;
  photoURL?: string;
  avatarUrl?: string;
  role?: string;
  churchId?: string;
  instruments?: string[];
  vocalRange?: string;
  fcmTokens?: string[];
  roles?: {
    worship?: string[];
    multimedia?: string[];
    secretariat?: string[];
    dance?: string[];
  };
  danceStyles?: string[];
}

const isWorshipRole = (roleKey: string): boolean => {
  const baseKey = roleKey.replace(/_\d+$/, "");
  const worshipBaseKeys = [
    "mainMinister",
    "soprano",
    "contralto",
    "mezzoSoprano",
    "baritone",
    "keyboardist",
    "acousticGuitarist",
    "electricGuitarist",
    "bassist",
    "drummer"
  ];
  return worshipBaseKeys.includes(baseKey) || baseKey.startsWith("custom_instrument_");
};

export default function SchedulesPage() {
  const { user, userData } = useAuth();
  const { token } = useNotifications(); // Initialize notifications for the current user

  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [viewMode, setViewMode] = useState<"week" | "month">("week");
  const [weekOffset, setWeekOffset] = useState<number>(0);
  const [monthOffset, setMonthOffset] = useState<number>(0);
  const [churches, setChurches] = useState<Church[]>([]);
  const [bands, setBands] = useState<Band[]>([]);
  const [services, setServices] = useState<ServiceType[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [teamAvailability, setTeamAvailability] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);

  // States for Playlist & Rehearsal
  const [personalSongs, setPersonalSongs] = useState<Song[]>([]);
  const [isPlaylistModalOpen, setIsPlaylistModalOpen] = useState(false);
  const [playlistSchedule, setPlaylistSchedule] = useState<Schedule | null>(null);
  const [rehearsalDate, setRehearsalDate] = useState("");
  const [rehearsalTime, setRehearsalTime] = useState("");
  const [selectedPlaylistSongs, setSelectedPlaylistSongs] = useState<string[]>([]);
  const [savingPlaylist, setSavingPlaylist] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);
  const [playlistSearchTerm, setPlaylistSearchTerm] = useState("");
  const [viewingSongDetails, setViewingSongDetails] = useState<Song | null>(null);
  const [copiedSheet, setCopiedSheet] = useState(false);
  const [copiedDancePlaylist, setCopiedDancePlaylist] = useState(false);
  const [dancePlaylistSearchTerm, setDancePlaylistSearchTerm] = useState("");

  const getSongAddedByInfo = (song: Song) => {
    const authorId = song.ownerId || song.createdBy;
    if (!authorId) {
      return {
        name: "Equipe de Louvor",
        role: "Ministério de Louvor",
      };
    }
    if (user && user.uid === authorId) {
      return {
        name: userData?.name || user.displayName || "Você",
        role: "Ministro / Músico",
      };
    }
    const member = members.find((m) => m.uid === authorId);
    if (member) {
      return {
        name: member.name,
        role: member.role || "Membro do Louvor",
      };
    }
    return {
      name: "Integrante do Ministério",
      role: "Ministério de Louvor",
    };
  };

  const handleOpenSongDetails = async (songId: string, preloadedSong?: Song) => {
    if (preloadedSong && (preloadedSong.key || preloadedSong.sheet || preloadedSong.ownerId || preloadedSong.link)) {
      setViewingSongDetails(preloadedSong);
      return;
    }

    const found = songs.find((s) => s.id === songId) || personalSongs.find((s) => s.id === songId);
    if (found && (found.key || found.sheet || found.ownerId || found.link)) {
      setViewingSongDetails(found);
      return;
    }

    try {
      const docSnap = await getDoc(doc(db, "songs", songId));
      if (docSnap.exists()) {
        const data = docSnap.data();
        const fullSong: Song = {
          id: docSnap.id,
          title: data.title || found?.title || "Música",
          artist: data.artist || found?.artist || "",
          key: data.key || "",
          bpm: data.bpm || "",
          sheet: data.sheet || "",
          link: data.link || "",
          timeSignature: data.timeSignature || "",
          tags: data.tags || [],
          observations: data.observations || "",
          ownerId: data.ownerId || data.createdBy || "",
          createdBy: data.createdBy || "",
          createdAt: data.createdAt,
        };
        setViewingSongDetails(fullSong);
      } else if (found) {
        setViewingSongDetails(found);
      }
    } catch (err) {
      console.error("Erro ao buscar detalhes da música:", err);
      if (found) setViewingSongDetails(found);
    }
  };

  const [activeTab, setActiveTab] = useState<"worship" | "multimedia" | "dance">("worship");
  const [selectedScheduleForView, setSelectedScheduleForView] = useState<Schedule | null>(null);
  const [dayMultipleSchedulesModal, setDayMultipleSchedulesModal] = useState<{
    dateStr: string;
    dayNumber: number;
    schedules: Schedule[];
  } | null>(null);
  const [dayEmptyModal, setDayEmptyModal] = useState<{
    dateStr: string;
    dayNumber: number;
  } | null>(null);
  const [isMultimediaModalOpen, setIsMultimediaModalOpen] = useState(false);
  const [multimediaDate, setMultimediaDate] = useState("");
  const [multimediaLocationType, setMultimediaLocationType] = useState<"internal" | "external">("internal");
  const [multimediaLocationName, setMultimediaLocationName] = useState("");
  const [multimediaServiceId, setMultimediaServiceId] = useState("");
  const [multimediaNotes, setMultimediaNotes] = useState("");
  const [multimediaDateError, setMultimediaDateError] = useState("");
  const [multimediaDeptMemberUids, setMultimediaDeptMemberUids] = useState<string[]>([]);
  const [multimediaConfig, setMultimediaConfig] = useState<Record<string, { enabled: boolean; count: number }>>({
    audioOperator: { enabled: true, count: 1 },
    pcOperator: { enabled: true, count: 2 },
    socialMediaOperator: { enabled: true, count: 1 },
    photographyOperator: { enabled: true, count: 2 },
    cameraOperator: { enabled: true, count: 1 },
  });

  const [multimediaProfiles, setMultimediaProfiles] = useState<any[]>([]);
  const [selectedMultimediaProfileId, setSelectedMultimediaProfileId] = useState<string>("padrao");
  const [multimediaCustomRoleMetadata, setMultimediaCustomRoleMetadata] = useState<any>({});
  const [isBulkConfirmingAttendance, setIsBulkConfirmingAttendance] = useState(false);
  const [bulkPresenceFeedback, setBulkPresenceFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [isAttendanceModalOpen, setIsAttendanceModalOpen] = useState(false);
  const [updatingAttendanceUid, setUpdatingAttendanceUid] = useState<string | null>(null);
  const [attendanceSearchTerm, setAttendanceSearchTerm] = useState("");

  const [multimediaRolesForm, setMultimediaRolesForm] = useState<Record<string, string[]>>({
    audioOperators: [],
    pcOperators: [],
    socialMediaOperators: [],
    photographyOperators: [],
    cameraOperators: [],
  });

  // Dance Ministry States
  const [isDanceModalOpen, setIsDanceModalOpen] = useState(false);
  const [danceDate, setDanceDate] = useState("");
  const [danceLocationType, setDanceLocationType] = useState<"internal" | "external">("internal");
  const [danceLocationName, setDanceLocationName] = useState("");
  const [danceServiceId, setDanceServiceId] = useState("");
  const [danceChoreography, setDanceChoreography] = useState("");
  const [danceCostume, setDanceCostume] = useState("");
  const [danceNotes, setDanceNotes] = useState("");
  const [danceDateError, setDanceDateError] = useState("");
  const [danceDeptMemberUids, setDanceDeptMemberUids] = useState<string[]>([]);
  const [danceConfig, setDanceConfig] = useState<Record<string, { enabled: boolean; count: number }>>({});
  const [danceProfiles, setDanceProfiles] = useState<any[]>([]);
  const [selectedDanceProfileId, setSelectedDanceProfileId] = useState<string>("padrao");
  const [danceCustomRoleMetadata, setDanceCustomRoleMetadata] = useState<any>({});
  const [danceAvailableRoles, setDanceAvailableRoles] = useState<string[]>([]);
  const [danceRolesForm, setDanceRolesForm] = useState<Record<string, string[]>>({});
  const [danceActionFeedback, setDanceActionFeedback] = useState<{
    message: string;
    type: "success" | "info" | "warning";
  } | null>(null);

  const sanitizeDanceRoles = (
    roles?: Record<string, any>,
    availableRoles?: string[]
  ) => {
    if (!roles) return {};
    const clean: Record<string, { enabled: boolean; count: number }> = {};
    const hasAvailableFilter = Array.isArray(availableRoles);

    Object.entries(roles).forEach(([key, val]) => {
      // Exclude hardcoded options Dançarinos, Coreógrafo, Figurino & Acessórios, and danceLeader
      if (!["dancers", "choreographer", "costume", "danceLeader"].includes(key)) {
        const isAvailable = !hasAvailableFilter || availableRoles.includes(key);
        const isEnabled = Boolean(val?.enabled) && isAvailable;
        const count = isEnabled ? (Number(val?.count) || 0) : 0;

        clean[key] = {
          enabled: isEnabled && count > 0,
          count: count,
        };
      }
    });
    return clean;
  };

  const handleSelectDanceProfile = (profileId: string) => {
    setSelectedDanceProfileId(profileId);
    const targetProfile = danceProfiles.find((p) => p.id === profileId);
    if (targetProfile && targetProfile.roles) {
      const cleanRoles = sanitizeDanceRoles(targetProfile.roles, danceAvailableRoles);
      setDanceConfig(cleanRoles);
      setDanceRolesForm((prev) => {
        const resetForm: Record<string, string[]> = {};
        Object.keys(cleanRoles).forEach((key) => {
          if (cleanRoles[key]?.enabled && (cleanRoles[key]?.count ?? 0) > 0) {
            const targetCount = cleanRoles[key]?.count || 0;
            const currentArr = prev[key] || [];
            if (currentArr.length >= targetCount) {
              resetForm[key] = currentArr.slice(0, targetCount);
            } else {
              const filled = [...currentArr];
              while (filled.length < targetCount) {
                filled.push("");
              }
              resetForm[key] = filled;
            }
          }
        });
        return resetForm;
      });
    }
  };

  const getDanceRolesToDisplay = () => {
    const standardMap: Record<string, { title: string; key: string; icon: any }> = {
      rehearsalDirector: { title: "Diretor(a) de Ensaio", key: "rehearsalDirector", icon: Clock },
    };

    const rolesList: { title: string; key: string; configKey: string; icon: any }[] = [];

    // Obey strictly the selected dance scale profile, ignoring dancers, choreographer, costume, and danceLeader
    Object.keys(danceConfig).forEach((configKey) => {
      if (["dancers", "choreographer", "costume", "danceLeader"].includes(configKey)) return;
      if (danceAvailableRoles.length > 0 && !danceAvailableRoles.includes(configKey)) return;

      const cfg = danceConfig[configKey];
      if (cfg && cfg.enabled && (cfg.count ?? 0) > 0) {
        if (standardMap[configKey]) {
          rolesList.push({
            title: standardMap[configKey].title,
            key: standardMap[configKey].key,
            configKey: configKey,
            icon: standardMap[configKey].icon,
          });
        } else {
          const meta = danceCustomRoleMetadata[configKey] || { label: configKey };
          rolesList.push({
            title: meta.label || configKey,
            key: configKey,
            configKey: configKey,
            icon: BallerinaIcon,
          });
        }
      }
    });

    return rolesList;
  };

  const fetchDanceDeptMembers = async () => {
    if (!userData?.churchId) return;
    try {
      const snap = await getDocs(
        collection(db, "churches", userData.churchId, "departments", "dance", "members")
      );
      const uids = snap.docs.map((d) => d.id);
      setDanceDeptMemberUids(uids);
    } catch (err) {
      console.error("Error fetching dance dept members:", err);
    }
  };

  const loadDanceConfig = async () => {
    if (!userData?.churchId) return null;
    try {
      const docRef = doc(db, "services", `dance_scale_config_${userData.churchId}`);
      const snap = await getDoc(docRef);
      const defaultRoles: Record<string, { enabled: boolean; count: number }> = {};

      if (snap.exists()) {
        const data = snap.data();
        const loadedCustomMetadata = data.customRoleMetadata || {};
        setDanceCustomRoleMetadata(loadedCustomMetadata);

        const loadedAvailable: string[] = Array.isArray(data.availableInstruments)
          ? data.availableInstruments.filter(
              (k: string) => k !== "danceLeader" && k !== "rehearsalDirector"
            )
          : Object.keys(loadedCustomMetadata);
        setDanceAvailableRoles(loadedAvailable);

        let loadedProfiles: any[] = [];
        if (data.profiles && Array.isArray(data.profiles)) {
          loadedProfiles = data.profiles.map((p: any) => ({
            ...p,
            roles: sanitizeDanceRoles(p.roles, loadedAvailable),
          }));
        } else if (data.profiles && typeof data.profiles === "object") {
          loadedProfiles = Object.entries(data.profiles).map(([pId, pData]: [string, any]) => ({
            id: pId,
            name: pData.name || pId,
            roles: sanitizeDanceRoles(pData.roles, loadedAvailable),
          }));
        }

        if (loadedProfiles.length === 0) {
          loadedProfiles = [
            {
              id: "padrao",
              name: "Padrão",
              roles: sanitizeDanceRoles(data.roles || defaultRoles, loadedAvailable),
            },
          ];
        }

        setDanceProfiles(loadedProfiles);
        const pId = selectedDanceProfileId || data.activeProfileId || loadedProfiles[0]?.id || "padrao";
        const currentProfile = loadedProfiles.find((p) => p.id === pId) || loadedProfiles[0];
        const activeRoles = sanitizeDanceRoles(currentProfile.roles || data.roles || defaultRoles, loadedAvailable);
        setDanceConfig(activeRoles);
        return { loadedProfiles, activeRoles, activeProfileId: currentProfile?.id || pId, availableRoles: loadedAvailable };
      } else {
        const fallbackProfiles = [
          {
            id: "padrao",
            name: "Padrão",
            roles: defaultRoles,
          },
        ];
        setDanceAvailableRoles([]);
        setDanceProfiles(fallbackProfiles);
        setDanceConfig(defaultRoles);
        return { loadedProfiles: fallbackProfiles, activeRoles: defaultRoles, activeProfileId: "padrao", availableRoles: [] };
      }
    } catch (err) {
      console.error("Error loading dance config:", err);
      return null;
    }
  };

  const handleSelectMultimediaProfile = (profileId: string) => {
    setSelectedMultimediaProfileId(profileId);
    const targetProfile = multimediaProfiles.find((p) => p.id === profileId);
    if (targetProfile && targetProfile.roles) {
      setMultimediaConfig(targetProfile.roles);
      
      // Keep multimediaRolesForm aligned with the newly selected profile roles count
      setMultimediaRolesForm((prev) => {
        const resetForm: Record<string, string[]> = { ...prev };
        Object.keys(targetProfile.roles).forEach((key) => {
          const dbKey = key.endsWith("s") ? key : `${key}s`;
          const targetCount = targetProfile.roles[key]?.count || 0;
          const currentArr = prev[dbKey] || [];
          if (currentArr.length > targetCount) {
            resetForm[dbKey] = currentArr.slice(0, targetCount);
          } else {
            const filled = [...currentArr];
            while (filled.length < targetCount) {
              filled.push("");
            }
            resetForm[dbKey] = filled;
          }
        });
        return resetForm;
      });
    }
  };

  const getMultimediaRolesToDisplay = () => {
    const standardMap: Record<string, { title: string; key: string; icon: any }> = {
      audioOperator: { title: "Operador de Áudio", key: "audioOperators", icon: Mic2 },
      pcOperator: { title: "Operador de Projeção (PC)", key: "pcOperators", icon: Monitor },
      socialMediaOperator: { title: "Operador de Redes Sociais", key: "socialMediaOperators", icon: Share2 },
      photographyOperator: { title: "Fotógrafos", key: "photographyOperators", icon: Camera },
      cameraOperator: { title: "Operador de Câmera", key: "cameraOperators", icon: Video },
    };

    const rolesList: { title: string; key: string; configKey: string; icon: any }[] = [];

    // Add standard ones in order
    Object.keys(standardMap).forEach((configKey) => {
      const cfg = multimediaConfig[configKey];
      if (cfg && cfg.enabled) {
        rolesList.push({
          title: standardMap[configKey].title,
          key: standardMap[configKey].key,
          configKey: configKey,
          icon: standardMap[configKey].icon,
        });
      }
    });

    // Add custom ones from metadata/config
    Object.keys(multimediaConfig).forEach((configKey) => {
      if (standardMap[configKey]) return; // already added

      const cfg = multimediaConfig[configKey];
      if (cfg && cfg.enabled) {
        const meta = multimediaCustomRoleMetadata[configKey] || { label: configKey };
        rolesList.push({
          title: meta.label || configKey,
          key: configKey.endsWith("s") ? configKey : `${configKey}s`,
          configKey: configKey,
          icon: Sliders,
        });
      }
    });

    return rolesList;
  };

  const fetchMultimediaDeptMembers = async () => {
    if (!userData?.churchId) return;
    try {
      const snap = await getDocs(
        collection(db, "churches", userData.churchId, "departments", "multimedia", "members")
      );
      const uids = snap.docs.map((d) => d.id);
      setMultimediaDeptMemberUids(uids);
    } catch (err) {
      console.error("Error fetching multimedia dept members:", err);
    }
  };

  const loadMultimediaConfig = async () => {
    if (!userData?.churchId) return;
    try {
      const docRef = doc(db, "services", `multimedia_scale_config_${userData.churchId}`);
      const snap = await getDoc(docRef);
      const defaultRoles = {
        audioOperator: { enabled: true, count: 1 },
        pcOperator: { enabled: true, count: 2 },
        socialMediaOperator: { enabled: true, count: 1 },
        photographyOperator: { enabled: true, count: 2 },
        cameraOperator: { enabled: true, count: 1 },
      };

      if (snap.exists()) {
        const data = snap.data();
        setMultimediaCustomRoleMetadata(data.customRoleMetadata || {});

        const loadedCustomMetadata = data.customRoleMetadata || {};
        const combinedDefaultRoles: Record<string, { enabled: boolean; count: number }> = { ...defaultRoles };
        Object.keys(loadedCustomMetadata).forEach((key) => {
          combinedDefaultRoles[key] = { enabled: false, count: 0 };
        });

        let loadedProfiles: any[] = [];
        if (data.profiles && Array.isArray(data.profiles)) {
          loadedProfiles = data.profiles;
        } else if (data.profiles && typeof data.profiles === "object") {
          loadedProfiles = Object.entries(data.profiles).map(([pId, pData]: [string, any]) => ({
            id: pId,
            name: pData.name || pId,
            roles: pData.roles || combinedDefaultRoles,
          }));
        }

        if (loadedProfiles.length === 0) {
          loadedProfiles = [
            {
              id: "padrao",
              name: "Padrão",
              roles: data.roles || combinedDefaultRoles,
            },
          ];
        }

        setMultimediaProfiles(loadedProfiles);
        
        const pId = selectedMultimediaProfileId || data.activeProfileId || "padrao";
        const currentProfile = loadedProfiles.find((p) => p.id === pId) || loadedProfiles[0];
        setMultimediaConfig(currentProfile.roles || data.roles || combinedDefaultRoles);
      } else {
        const fallbackProfiles = [
          {
            id: "padrao",
            name: "Padrão",
            roles: defaultRoles,
          },
        ];
        setMultimediaProfiles(fallbackProfiles);
        setMultimediaConfig(defaultRoles);
        setMultimediaCustomRoleMetadata({});
      }
    } catch (err) {
      console.error("Error loading multimedia config in schedules page:", err);
    }
  };

  const [worshipScaleConfig, setWorshipScaleConfig] = useState<any>(null);
  const [worshipProfiles, setWorshipProfiles] = useState<any[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState<string>("padrao");
  const [customRoleMetadata, setCustomRoleMetadata] = useState<Record<string, { label: string; desc: string; isCustom?: boolean }>>({});
  const [availableInstruments, setAvailableInstruments] = useState<string[]>([]);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<Schedule | null>(null);
  const [dateError, setDateError] = useState("");

  const [formData, setFormData] = useState({
    date: "",
    churchId: "",
    bandId: "", // Default placeholder
    serviceId: "",
    songs: [] as string[],
    roles: {
      mainMinister: "",
      drummer: "",
      bassist: "",
      keyboardist: "",
      acousticGuitarist: "",
      electricGuitarist: "",
      baritone: "",
      contralto: "",
      soprano: "",
      mezzoSoprano: "",
      audioTech: "",
      projectionOperator: "",
      mediaCreator: "",
      socialMediaManager: "",
    } as Record<string, any>,
    notes: "",
    locationType: "internal" as "internal" | "external",
    locationName: "",
  });

  const loadWorshipScaleConfig = async () => {
    if (!userData?.churchId) return;
    try {
      const docRef = doc(db, "services", `worship_scale_config_${userData.churchId}`);
      const snap = await getDoc(docRef);
      const defaultRoles = {
        mainMinister: { enabled: true, count: 1 },
        drummer: { enabled: true, count: 1 },
        bassist: { enabled: true, count: 1 },
        keyboardist: { enabled: true, count: 1 },
        acousticGuitarist: { enabled: true, count: 1 },
        electricGuitarist: { enabled: true, count: 1 },
        baritone: { enabled: false, count: 0 },
        contralto: { enabled: false, count: 0 },
        soprano: { enabled: false, count: 0 },
        mezzoSoprano: { enabled: false, count: 0 },
        audioTech: { enabled: true, count: 1 },
        projectionOperator: { enabled: true, count: 1 },
        mediaCreator: { enabled: true, count: 1 },
        socialMediaManager: { enabled: true, count: 1 },
      } as Record<string, { enabled: boolean; count: number }>;

      if (snap.exists()) {
        const data = snap.data();
        setWorshipScaleConfig(data);
        
        const loadedCustomMetadata = data.customRoleMetadata || {};
        setCustomRoleMetadata(loadedCustomMetadata);

        const combinedDefaultRoles = { ...defaultRoles };
        Object.keys(loadedCustomMetadata).forEach((key) => {
          combinedDefaultRoles[key] = { enabled: false, count: 0 };
        });

        const loadedAvailable = data.availableInstruments || Object.keys(combinedDefaultRoles);
        setAvailableInstruments(loadedAvailable);

        let loadedProfiles: any[] = [];
        if (data.profiles && Array.isArray(data.profiles)) {
          loadedProfiles = data.profiles;
        } else if (data.profiles && typeof data.profiles === "object") {
          loadedProfiles = Object.entries(data.profiles).map(([pId, pData]: [string, any]) => ({
            id: pId,
            name: pData.name || pId,
            roles: pData.roles || combinedDefaultRoles,
          }));
        }

        if (loadedProfiles.length === 0) {
          loadedProfiles = [
            {
              id: "padrao",
              name: "Padrão",
              roles: data.roles || combinedDefaultRoles,
            },
          ];
        }
        setWorshipProfiles(loadedProfiles);
      } else {
        const fallbackProfiles = [
          {
            id: "padrao",
            name: "Padrão",
            roles: defaultRoles,
          },
        ];
        setWorshipProfiles(fallbackProfiles);
        setAvailableInstruments(Object.keys(defaultRoles));
        setCustomRoleMetadata({});
      }
    } catch (err) {
      console.error("Error loading worship config in schedules page:", err);
    }
  };

  useEffect(() => {
    async function init() {
      if (!userData?.churchId) return;

      setLoading(true);
      try {
        await Promise.all([
          fetchSchedules(),
          fetchChurches(),
          fetchBands(),
          fetchServices(),
          fetchSongs(),
          fetchMembers(),
          fetchMultimediaDeptMembers(),
          fetchDanceDeptMembers(),
          loadMultimediaConfig(),
          loadDanceConfig(),
          loadWorshipScaleConfig(),
          fetchPersonalSongs(),
        ]);
      } catch (err) {
        console.error("Initialization error:", err);
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [userData?.churchId, user?.uid]);

  useEffect(() => {
    if (danceDate) {
      fetchTeamAvailability(danceDate);

      // Auto-select service for dance based on day of week
      const selectedDate = new Date(`${danceDate}T12:00:00`);
      const dayNames = [
        "Domingo",
        "Segunda-feira",
        "Terça-feira",
        "Quarta-feira",
        "Quinta-feira",
        "Sexta-feira",
        "Sábado",
      ];
      const dayOfWeek = dayNames[selectedDate.getDay()];

      const matchingService = services.find(
        (s) => s.dayOfWeek === dayOfWeek && s.churchId === userData?.churchId,
      );
      const currentService = services.find((s) => s.id === danceServiceId);

      // Change service if none is selected OR if the selected one doesn't match the new day
      if (
        matchingService &&
        (!currentService || currentService.dayOfWeek !== dayOfWeek)
      ) {
        setDanceServiceId(matchingService.id);
      }
    }
  }, [danceDate, userData?.churchId, isDanceModalOpen, services, danceServiceId]);

  // Real-time schedules observer
  useEffect(() => {
    if (!userData?.churchId) return;

    const q = query(
      collection(db, "schedules"),
      where("churchId", "==", userData.churchId),
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const data = snap.docs.map((doc) => ({ ...doc.data() }) as Schedule);
        // Sort in memory to keep newest schedules on top
        data.sort(
          (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
        );
        setSchedules(data);
      },
      (err) => {
        console.error("Error with real-time schedules snapshot listener:", err);
      }
    );

    return () => unsubscribe();
  }, [userData?.churchId]);

  // Sync selectedScheduleForView in real-time when schedules update
  useEffect(() => {
    if (selectedScheduleForView && schedules.length > 0) {
      const updated = schedules.find((s) => s.id === selectedScheduleForView.id);
      if (updated) {
        if (JSON.stringify(updated) !== JSON.stringify(selectedScheduleForView)) {
          setSelectedScheduleForView(updated);
        }
      }
    }
  }, [schedules, selectedScheduleForView]);

  useEffect(() => {
    if (multimediaDate) {
      fetchTeamAvailability(multimediaDate);

      // Auto-select service for multimedia based on day of week
      const selectedDate = new Date(`${multimediaDate}T12:00:00`);
      const dayNames = [
        "Domingo",
        "Segunda-feira",
        "Terça-feira",
        "Quarta-feira",
        "Quinta-feira",
        "Sexta-feira",
        "Sábado",
      ];
      const dayOfWeek = dayNames[selectedDate.getDay()];

      const matchingService = services.find(
        (s) => s.dayOfWeek === dayOfWeek && s.churchId === userData?.churchId,
      );
      const currentService = services.find((s) => s.id === multimediaServiceId);

      // Change service if none is selected OR if the selected one doesn't match the new day
      if (
        matchingService &&
        (!currentService || currentService.dayOfWeek !== dayOfWeek)
      ) {
        setMultimediaServiceId(matchingService.id);
      }
    }
  }, [multimediaDate, userData?.churchId, isMultimediaModalOpen, services, multimediaServiceId]);

  useEffect(() => {
    setDateError("");
    if (formData.date) {
      fetchTeamAvailability(formData.date);

      // Auto-select service based on day of week
      const selectedDate = new Date(`${formData.date}T12:00:00`);
      const dayNames = [
        "Domingo",
        "Segunda-feira",
        "Terça-feira",
        "Quarta-feira",
        "Quinta-feira",
        "Sexta-feira",
        "Sábado",
      ];
      const dayOfWeek = dayNames[selectedDate.getDay()];

      const matchingService = services.find(
        (s) => s.dayOfWeek === dayOfWeek && s.churchId === formData.churchId,
      );
      const currentService = services.find((s) => s.id === formData.serviceId);

      // Change service if none is selected OR if the selected one doesn't match the new day
      if (
        matchingService &&
        (!currentService || currentService.dayOfWeek !== dayOfWeek)
      ) {
        setFormData((prev) => ({ ...prev, serviceId: matchingService.id }));
      }
    } else {
      setTeamAvailability([]);
    }
  }, [formData.date, formData.churchId, isModalOpen, services]);

  async function fetchTeamAvailability(dateString: string) {
    if (!userData?.churchId || !dateString) return;

    setAvailabilityLoading(true);
    try {
      const selectedDate = new Date(`${dateString}T12:00:00`);
      const year = selectedDate.getFullYear();
      const month = selectedDate.getMonth();
      const day = selectedDate.getDate();

      // 1. Fetch users directly associated via profile churchId
      const membersQ = query(
        collection(db, "users"),
        where("churchId", "==", userData.churchId),
      );
      const membersSnap = await getDocs(membersQ);
      const membersMap = new Map<string, any>();
      membersSnap.docs.forEach((d) => {
        membersMap.set(d.id, { uid: d.id, ...d.data() });
      });

      // 2. Fetch users associated via departmental members subcollections
      const departments = ["worship", "multimedia", "secretariat"];
      for (const dept of departments) {
        try {
          const deptSnap = await getDocs(
            collection(db, "churches", userData.churchId, "departments", dept, "members")
          );
          for (const docSnap of deptSnap.docs) {
            const memberUid = docSnap.id;
            if (!membersMap.has(memberUid)) {
              // Fetch user profile for this department member
              const userProfileSnap = await getDoc(doc(db, "users", memberUid));
              if (userProfileSnap.exists()) {
                membersMap.set(memberUid, { uid: memberUid, ...userProfileSnap.data() });
              }
            }
          }
        } catch (err) {
          console.error(`Error loading schedule department members for ${dept}:`, err);
        }
      }

      const availabilityQ = query(
        collection(db, "availability"),
        where("churchId", "==", userData.churchId),
        where("year", "==", year),
        where("month", "==", month)
      );
      const availabilitySnap = await getDocs(availabilityQ);
      const suffix = `_${year}_${month}`;
      const records: { userId: string; days: number[] }[] = [];

      availabilitySnap.docs.forEach((docSnap) => {
        const data = docSnap.data();
        const uid =
          typeof data.userId === "string" && data.userId
            ? data.userId
            : docSnap.id.endsWith(suffix)
              ? docSnap.id.slice(0, -suffix.length)
              : "";
        if (uid && membersMap.has(uid)) {
          records.push({
            userId: uid,
            days: Array.isArray(data.days) ? data.days : [],
          });
        }
      });

      // Filter records to only those who are available on the specific day
      const availableUserIds = records
        .filter((rec) => rec.days.includes(day))
        .map((rec) => rec.userId);

      setTeamAvailability(availableUserIds);
    } catch (err) {
      console.error("Error fetching team availability:", err);
    } finally {
      setAvailabilityLoading(false);
    }
  }

  async function fetchSchedules() {
    if (!userData?.churchId) return;
    setLoading(true);
    try {
      const q = query(
        collection(db, "schedules"),
        where("churchId", "==", userData.churchId),
        // Removed orderBy temporarily to test if it's an index issue or rule issue
      );
      const snap = await getDocs(q);
      const data = snap.docs.map((doc) => ({ ...doc.data() }) as Schedule);
      // Sort in memory to avoid index requirements for now if that's the issue
      data.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );
      setSchedules(data);
    } catch (e) {
      handleFirestoreError(e, OperationType.LIST, "schedules");
    } finally {
      setLoading(false);
    }
  }

  async function fetchChurches() {
    if (!userData?.churchId) return;
    const snap = await getDoc(doc(db, "churches", userData.churchId));
    if (snap.exists()) {
      setChurches([{ id: snap.id, name: snap.data().name }]);
    }
  }

  async function fetchBands() {
    if (!userData?.churchId) return;
    const q = query(
      collection(db, "bands"),
      where("churchId", "==", userData.churchId),
    );
    const snap = await getDocs(q);
    setBands(snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }) as Band));
  }

  async function fetchServices() {
    if (!userData?.churchId) return;
    const q = query(
      collection(db, "services"),
      where("churchId", "==", userData.churchId),
    );
    const snap = await getDocs(q);
    setServices(
      snap.docs.map((doc) => ({
        id: doc.id,
        churchId: doc.data().churchId,
        name: doc.data().name,
        dayOfWeek: doc.data().dayOfWeek,
        status: doc.data().status === "inactive" ? "inactive" : "active",
      })),
    );
  }

  async function fetchSongs() {
    if (!userData?.churchId) return;
    const q = query(
      collection(db, "songs"),
      where("churchId", "==", userData.churchId),
    );
    const snap = await getDocs(q);
    setSongs(
      snap.docs.map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          title: data.title || "",
          artist: data.artist || "",
          key: data.key || "",
          bpm: data.bpm || "",
          sheet: data.sheet || "",
          link: data.link || "",
          timeSignature: data.timeSignature || "",
          tags: data.tags || [],
          observations: data.observations || "",
          ownerId: data.ownerId || data.createdBy || "",
          createdBy: data.createdBy || "",
          createdAt: data.createdAt,
        };
      }),
    );
  }

  async function fetchPersonalSongs() {
    if (!user) return;
    try {
      const q = query(
        collection(db, "songs"),
        where("ownerId", "==", user.uid),
      );
      const snap = await getDocs(q);
      setPersonalSongs(
        snap.docs.map((doc) => {
          const data = doc.data();
          return {
            id: doc.id,
            title: data.title || "",
            artist: data.artist || "",
            key: data.key || "",
            bpm: data.bpm || "",
            sheet: data.sheet || "",
            link: data.link || "",
            timeSignature: data.timeSignature || "",
            tags: data.tags || [],
            observations: data.observations || "",
            ownerId: data.ownerId || user.uid,
            createdBy: data.createdBy || user.uid,
            createdAt: data.createdAt,
          };
        }) as Song[]
      );
    } catch (err) {
      console.error("Error fetching personal songs:", err);
    }
  }

  async function handleSavePlaylist(e: React.FormEvent) {
    e.preventDefault();
    if (!playlistSchedule || !user) return;

    setPlaylistError(null);
    setSavingPlaylist(true);
    try {
      const scheduleId = playlistSchedule.id;
      const churchId = playlistSchedule.churchId || userData?.churchId || "";

      // 1. Save to custom 'playlists' collection/table
      const playlistRef = doc(db, "playlists", scheduleId);
      const playlistSnap = await getDoc(playlistRef);
      const existingPlaylist = playlistSnap.exists() ? playlistSnap.data() : null;

      const playlistData = {
        id: scheduleId,
        scheduleId: scheduleId,
        churchId: churchId,
        songs: selectedPlaylistSongs,
        rehearsalDate,
        rehearsalTime,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
        ...(existingPlaylist
          ? {
              createdAt: existingPlaylist.createdAt || serverTimestamp(),
              createdBy: existingPlaylist.createdBy || user.uid,
            }
          : {
              createdAt: serverTimestamp(),
              createdBy: user.uid,
            }
        ),
      };

      await setDoc(playlistRef, playlistData);

      // 2. Update 'schedules' collection to link to playlist (keeping cache for instant render/retrieval)
      const docRef = doc(db, "schedules", playlistSchedule.id);
      const updateData = {
        rehearsalDate,
        rehearsalTime,
        playlist: selectedPlaylistSongs,
        playlistId: scheduleId,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      };

      await updateDoc(docRef, updateData);

      const updatedSchedule = {
        ...playlistSchedule,
        ...updateData,
      };

      setSelectedScheduleForView(updatedSchedule);
      setIsPlaylistModalOpen(false);
      setPlaylistSchedule(null);
      setPlaylistError(null);
      await fetchSchedules();
    } catch (err) {
      console.error("Error saving playlist and rehearsal details:", err);
      setPlaylistError("Erro ao salvar os dados do ensaio e playlist. Tente novamente.");
    } finally {
      setSavingPlaylist(false);
    }
  }

  async function fetchMembers() {
    if (!userData?.churchId) return;
    const q = query(
      collection(db, "users"),
      where("churchId", "==", userData.churchId),
    );
    const snap = await getDocs(q);
    const uniqueMembers = Array.from(
      new Map(
        snap.docs.map((doc) => [
          doc.id,
          {
            uid: doc.id,
            name: doc.data().name,
            role: doc.data().role,
            churchId: doc.data().churchId,
            instruments: doc.data().instruments,
            vocalRange: doc.data().vocalRange,
            roles: doc.data().roles,
            fcmTokens: doc.data().fcmTokens || [],
            danceStyles: doc.data().danceStyles || [],
          },
        ])
      ).values()
    );
    setMembers(uniqueMembers);
  }

  const getDeterministicScheduleId = (
    churchId: string,
    date: string,
    locationType: "internal" | "external",
    serviceId?: string,
    locationName?: string
  ) => {
    const cleanDate = date.split("T")[0];
    if (locationType === "internal" && serviceId) {
      return `scale_${churchId}_${cleanDate}_${serviceId}`;
    } else {
      const cleanLocation = (locationName || "external")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      return `scale_${churchId}_${cleanDate}_external_${cleanLocation}`;
    }
  };

  const extractMembersFromRoles = (rolesMap: Record<string, any>): string[] => {
    const uidSet = new Set<string>();
    Object.values(rolesMap || {}).forEach((val) => {
      if (typeof val === "string" && val.trim()) {
        uidSet.add(val.trim());
      } else if (Array.isArray(val)) {
        val.forEach((item) => {
          if (typeof item === "string" && item.trim()) {
            uidSet.add(item.trim());
          }
        });
      }
    });
    return Array.from(uidSet);
  };

  const pruneConfirmationsForMembers = (
    existingData: any,
    nextMembers: string[]
  ) => {
    const memberSet = new Set(nextMembers);
    const existingConfirmations = (existingData?.confirmations || {}) as Record<string, any>;
    const preservedConfirmations: Record<string, any> = {};
    Object.entries(existingConfirmations).forEach(([uid, conf]) => {
      if (memberSet.has(uid)) {
        preservedConfirmations[uid] = conf;
      }
    });
    const preservedConfirmed = Array.isArray(existingData?.confirmedMembers)
      ? existingData.confirmedMembers.filter((uid: string) => memberSet.has(uid))
      : [];
    const preservedDeclined = Array.isArray(existingData?.declinedMembers)
      ? existingData.declinedMembers.filter((uid: string) => memberSet.has(uid))
      : [];
    return {
      confirmations: preservedConfirmations,
      confirmedMembers: preservedConfirmed,
      declinedMembers: preservedDeclined,
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setDateError("");

    if (!canManageWorship) {
      setDateError("Você não tem permissão de líder para gerenciar escalas de louvor.");
      return;
    }

    const isInternal = formData.locationType === "internal";

    if (isInternal && !formData.serviceId) {
      setDateError("Por favor, selecione um culto para a escala interna.");
      return;
    }

    if (formData.locationType === "external" && !formData.locationName.trim()) {
      setDateError("Por favor, digite o local da escala externa.");
      return;
    }

    if (isInternal && formData.serviceId) {
      const selectedService = services.find((s) => s.id === formData.serviceId);
      if (selectedService && selectedService.dayOfWeek) {
        const selectedDate = new Date(`${formData.date}T12:00:00`);
        const dayMap: { [key: string]: number } = {
          Domingo: 0,
          "Segunda-feira": 1,
          "Terça-feira": 2,
          "Quarta-feira": 3,
          "Quinta-feira": 4,
          "Sexta-feira": 5,
          Sábado: 6,
        };
        const expectedDay = dayMap[selectedService.dayOfWeek];
        if (
          expectedDay !== undefined &&
          selectedDate.getDay() !== expectedDay
        ) {
          setDateError(
            `A data escolhida não corresponde ao dia do culto (${selectedService.dayOfWeek}).`,
          );
          return;
        }
      }
    }

    try {
      const scheduleId = getDeterministicScheduleId(
        formData.churchId,
        formData.date,
        formData.locationType,
        formData.serviceId,
        formData.locationName
      );

      // Atomic read-merge-write preserving other ministries' fields and confirmations
      const docRef = doc(db, "schedules", scheduleId);
      const { existingData, scheduleData } = await runTransaction(db, async (tx) => {
        const docSnap = await tx.get(docRef);
        const existing = docSnap.exists() ? (docSnap.data() as any) : null;

        // Preserve all existing roles from other departments (multimedia, dance, custom)
        const existingRoles = existing?.roles || {};
        const mergedRoles: Record<string, any> = {
          ...existingRoles,
          ...formData.roles,
        };

        const mergedMembers = extractMembersFromRoles(mergedRoles);
        const preservedAttendance = pruneConfirmationsForMembers(existing, mergedMembers);

        const nextData: Record<string, any> = {
          ...(existing || {}),
          id: scheduleId,
          date: formData.date,
          churchId: formData.churchId,
          bandId: formData.bandId || "master",
          serviceId: formData.serviceId || "",
          songs: formData.songs,
          roles: mergedRoles,
          members: mergedMembers,
          notes: formData.notes,
          multimediaNotes: existing?.multimediaNotes || "",
          locationType: formData.locationType,
          locationName:
            formData.locationType === "external" ? formData.locationName : "",
          rehearsalDate: existing?.rehearsalDate || "",
          rehearsalTime: existing?.rehearsalTime || "",
          playlist: existing?.playlist || [],
          playlistId: existing?.playlistId || "",
          profileId: selectedProfileId || "padrao",
          ...preservedAttendance,
          updatedAt: serverTimestamp(),
          updatedBy: user?.uid,
          createdAt: existing?.createdAt || serverTimestamp(),
          createdBy: existing?.createdBy || user?.uid,
        };

        tx.set(docRef, nextData);
        return { existingData: existing, scheduleData: nextData };
      });

      // Record Audit Log
      if (editingSchedule) {
        auditUpdate(
          "Schedule",
          docRef.id,
          `Escala de Louvor - ${formData.date}`,
          editingSchedule,
          scheduleData,
          { churchId: formData.churchId, departmentId: "louvor" }
        ).catch((err) => console.warn("Audit schedule update error:", err));
      } else {
        auditCreate(
          "Schedule",
          docRef.id,
          `Escala de Louvor - ${formData.date}`,
          scheduleData,
          { churchId: formData.churchId, departmentId: "louvor" }
        ).catch((err) => console.warn("Audit schedule create error:", err));
      }

      // Save internal notifications for each member via client SDK (runs under user's permissions)
      try {
        const churchName =
          churches.find((c) => c.id === formData.churchId)?.name ||
          "sua igreja";
        const formattedDate = new Date(formData.date).toLocaleDateString(
          "pt-BR",
        );
        const notifTitle = editingSchedule
          ? "Escala Atualizada!"
          : "Nova Escala!";
        const notifBody =
          formData.locationType === "external"
            ? `Você foi escalado para o evento externo em ${formData.locationName} no dia ${formattedDate}.`
            : `Você foi escalado para o dia ${formattedDate} na ${churchName}.`;

        const membersList = extractMembersFromRoles(formData.roles);
        const savePromises = membersList.map(async (mid) => {
          const notifId = `notif_${Date.now()}_${mid}`;
          return setDoc(doc(db, "notifications", notifId), {
            id: notifId,
            userId: mid,
            churchId: formData.churchId,
            senderId: user?.uid || "",
            title: notifTitle,
            body: notifBody,
            type: "schedule",
            read: false,
            createdAt: serverTimestamp(),
          });
        });
        await Promise.all(savePromises);

        if (membersList.length > 0 && user) {
          await fetch("/api/notifications/send", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${await user.getIdToken()}`,
            },
            body: JSON.stringify({
              title: notifTitle,
              body: notifBody,
              userIds: membersList,
            }),
          });
        }
      } catch (notifErr) {
        console.warn("Could not dispatch schedule notifications:", notifErr);
      }

      setIsModalOpen(false);
      setEditingSchedule(null);
      setFormData({
        date: "",
        churchId: "",
        bandId: "master",
        serviceId: "",
        songs: [],
        roles: {
          mainMinister: "",
          drummer: "",
          bassist: "",
          keyboardist: "",
          acousticGuitarist: "",
          electricGuitarist: "",
          baritone: "",
          contralto: "",
          soprano: "",
          mezzoSoprano: "",
          audioTech: "",
          projectionOperator: "",
          mediaCreator: "",
          socialMediaManager: "",
        },
        notes: "",
        locationType: "internal",
        locationName: "",
      });
      fetchSchedules();
    } catch (err) {
      handleFirestoreError(
        err,
        editingSchedule ? OperationType.UPDATE : OperationType.CREATE,
        `schedules/${editingSchedule?.id || "new"}`,
      );
    }
  };

  const toggleSelection = (id: string, field: "songs") => {
    setFormData((prev) => ({
      ...prev,
      [field]: prev[field].includes(id)
        ? prev[field].filter((x) => x !== id)
        : [...prev[field], id],
    }));
  };

  const handleRoleChange = (
    role: string,
    memberId: string,
  ) => {
    setFormData((prev) => ({
      ...prev,
      roles: {
        ...prev.roles,
        [role]: memberId,
      },
    }));
  };

  const handleProfileChangeAndLoadRoles = (pId: string) => {
    setSelectedProfileId(pId);
    const profile = worshipProfiles.find((p) => p.id === pId);
    if (profile && profile.roles) {
      setFormData((prev) => {
        const newRoles = { ...prev.roles };
        Object.keys(profile.roles).forEach((key) => {
          if (newRoles[key] === undefined) {
            newRoles[key] = "";
          }
        });
        return {
          ...prev,
          roles: newRoles,
        };
      });
    }
  };

  const filterMembersForRole = (
    membersToFilter: Member[],
    roleKey: string,
    churchId: string,
  ) => {
    let filtered = membersToFilter;

    // Standard list of multimedia role keys to skip music/band limitations
    const isMultimediaRole = [
      "audioTech", "audio_tech", "audioOperator", "audio_operator", "audio", "sound",
      "projectionOperator", "projection_operator", "pcOperator", "pc_operator", "projection", "pc",
      "mediaCreator", "media_creator", "cameraOperator", "camera_operator", "photographyOperator", "photography_operator", "camera", "photography", "video",
      "socialMediaManager", "social_media_manager", "socialMediaOperator", "social_media_operator", "social_media", "socialMedia"
    ].includes(roleKey);

    // 1. Filter by band membership if a specific band is selected (skip for multimedia roles)
    if (!isMultimediaRole && formData.bandId && formData.bandId !== "master") {
      const selectedBand = bands.find((b) => b.id === formData.bandId);
      const bandMemberIds = selectedBand?.memberIds || [];
      filtered = filtered.filter((m) => bandMemberIds.includes(m.uid));
    }

    // 2. Filter by availability if a date is selected and there is team availability
    if (formData.date && teamAvailability.length > 0) {
      // Check if we have at least one member with this requested role who is available
      const availableWithRole = filtered.filter((m) => {
        if (!teamAvailability.includes(m.uid)) return false;
        if (churchId && m.churchId !== churchId) return false;
        const insts = m.instruments || [];
        const vocal = m.vocalRange || "";
        switch (roleKey) {
          case "mainMinister":
            return (
              insts.includes("Voz") ||
              [
                "Baixo",
                "Tenor",
                "Barítono",
                "Soprano",
                "Contralto",
                "Mezzo",
              ].includes(vocal)
            );
          case "drummer":
            return insts.includes("Bateria");
          case "bassist":
            return insts.includes("Baixo");
          case "keyboardist":
            return insts.includes("Teclado");
          case "acousticGuitarist":
            return insts.includes("Violão") || insts.includes("Violino");
          case "electricGuitarist":
            return insts.includes("Guitarra");
          case "baritone":
            return ["Tenor", "Baixo", "Barítono"].includes(vocal);
          case "contralto":
            return vocal === "Contralto";
          case "soprano":
            return vocal === "Soprano";
          case "mezzoSoprano":
            return vocal === "Mezzo";
          case "audioTech":
          case "audio_tech":
          case "audioOperator":
          case "audio_operator":
            return (
              m.roles?.multimedia?.includes("audio_tech") ||
              m.roles?.multimedia?.includes("audio_operator") ||
              m.roles?.multimedia?.includes("audio") ||
              m.roles?.multimedia?.includes("sound") ||
              m.roles?.multimedia?.includes("audioTech") ||
              m.roles?.multimedia?.includes("audioOperator") ||
              false
            );
          case "projectionOperator":
          case "projection_operator":
          case "pcOperator":
          case "pc_operator":
          case "projection":
            return (
              m.roles?.multimedia?.includes("projection_operator") ||
              m.roles?.multimedia?.includes("pc_operator") ||
              m.roles?.multimedia?.includes("projection") ||
              m.roles?.multimedia?.includes("projectionOperator") ||
              m.roles?.multimedia?.includes("pcOperator") ||
              m.roles?.multimedia?.includes("pc") ||
              false
            );
          case "mediaCreator":
          case "media_creator":
          case "video":
          case "camera":
          case "camera_operator":
          case "cameraOperator":
          case "photography_operator":
          case "photographyOperator":
          case "photography":
            return (
              m.roles?.multimedia?.includes("media_creator") ||
              m.roles?.multimedia?.includes("camera_operator") ||
              m.roles?.multimedia?.includes("photography_operator") ||
              m.roles?.multimedia?.includes("mediaCreator") ||
              m.roles?.multimedia?.includes("cameraOperator") ||
              m.roles?.multimedia?.includes("photographyOperator") ||
              m.roles?.multimedia?.includes("camera") ||
              m.roles?.multimedia?.includes("photography") ||
              m.roles?.multimedia?.includes("video") ||
              false
            );
          case "socialMediaManager":
          case "social_media_manager":
          case "socialMediaOperator":
          case "social_media_operator":
          case "socialMedia":
          case "social_media":
            return (
              m.roles?.multimedia?.includes("social_media_manager") ||
              m.roles?.multimedia?.includes("social_media_operator") ||
              m.roles?.multimedia?.includes("socialMediaManager") ||
              m.roles?.multimedia?.includes("socialMediaOperator") ||
              m.roles?.multimedia?.includes("social_media") ||
              m.roles?.multimedia?.includes("socialMedia") ||
              false
            );
          case "photographyOperator":
            return (
              m.roles?.multimedia?.includes("photography_operator") ||
              m.roles?.multimedia?.includes("media_creator") ||
              m.roles?.multimedia?.includes("photography") ||
              m.roles?.multimedia?.includes("photographyOperator") ||
              false
            );
          default:
            return false;
        }
      });

      if (availableWithRole.length > 0) {
        filtered = filtered.filter((m) => teamAvailability.includes(m.uid));
      }
    }

    return filtered.filter((m) => {
      if (churchId && m.churchId !== churchId) return false;
      const insts = m.instruments || [];
      const vocal = m.vocalRange || "";
      switch (roleKey) {
        case "mainMinister":
          return (
            insts.includes("Voz") ||
            [
              "Baixo",
              "Tenor",
              "Barítono",
              "Soprano",
              "Contralto",
              "Mezzo",
            ].includes(vocal)
          );
        case "drummer":
          return insts.includes("Bateria");
        case "bassist":
          return insts.includes("Baixo");
        case "keyboardist":
          return insts.includes("Teclado");
        case "acousticGuitarist":
          return insts.includes("Violão") || insts.includes("Violino");
        case "electricGuitarist":
          return insts.includes("Guitarra");
        case "baritone":
          return ["Tenor", "Baixo", "Barítono"].includes(vocal);
        case "contralto":
          return vocal === "Contralto";
        case "soprano":
          return vocal === "Soprano";
        case "mezzoSoprano":
          return vocal === "Mezzo";
        case "audioTech":
        case "audio_tech":
        case "audioOperator":
        case "audio_operator":
          return (
            m.roles?.multimedia?.includes("audio_tech") ||
            m.roles?.multimedia?.includes("audio_operator") ||
            m.roles?.multimedia?.includes("audio") ||
            m.roles?.multimedia?.includes("sound") ||
            m.roles?.multimedia?.includes("audioTech") ||
            m.roles?.multimedia?.includes("audioOperator") ||
            false
          );
        case "projectionOperator":
        case "projection_operator":
        case "pcOperator":
        case "pc_operator":
        case "projection":
          return (
            m.roles?.multimedia?.includes("projection_operator") ||
            m.roles?.multimedia?.includes("pc_operator") ||
            m.roles?.multimedia?.includes("projection") ||
            m.roles?.multimedia?.includes("projectionOperator") ||
            m.roles?.multimedia?.includes("pcOperator") ||
            m.roles?.multimedia?.includes("pc") ||
            false
          );
        case "mediaCreator":
        case "media_creator":
        case "video":
        case "camera":
        case "camera_operator":
        case "cameraOperator":
        case "photography_operator":
        case "photographyOperator":
        case "photography":
          return (
            m.roles?.multimedia?.includes("media_creator") ||
            m.roles?.multimedia?.includes("camera_operator") ||
            m.roles?.multimedia?.includes("photography_operator") ||
            m.roles?.multimedia?.includes("mediaCreator") ||
            m.roles?.multimedia?.includes("cameraOperator") ||
            m.roles?.multimedia?.includes("photographyOperator") ||
            m.roles?.multimedia?.includes("camera") ||
            m.roles?.multimedia?.includes("photography") ||
            m.roles?.multimedia?.includes("video") ||
            false
          );
        case "socialMediaManager":
        case "social_media_manager":
        case "socialMediaOperator":
        case "social_media_operator":
        case "socialMedia":
        case "social_media":
          return (
            m.roles?.multimedia?.includes("social_media_manager") ||
            m.roles?.multimedia?.includes("social_media_operator") ||
            m.roles?.multimedia?.includes("socialMediaManager") ||
            m.roles?.multimedia?.includes("socialMediaOperator") ||
            m.roles?.multimedia?.includes("social_media") ||
            m.roles?.multimedia?.includes("socialMedia") ||
            false
          );
        case "photographyOperator":
          return (
            m.roles?.multimedia?.includes("photography_operator") ||
            m.roles?.multimedia?.includes("media_creator") ||
            m.roles?.multimedia?.includes("photography") ||
            m.roles?.multimedia?.includes("photographyOperator") ||
            false
          );
        case "cameraOperator":
          return (
            m.roles?.multimedia?.includes("camera_operator") ||
            m.roles?.multimedia?.includes("camera") ||
            m.roles?.multimedia?.includes("cameraOperator") ||
            false
          );
        default:
          if (roleKey.startsWith("custom_instrument_")) {
            const customMeta = customRoleMetadata[roleKey];
            if (customMeta && customMeta.label) {
              const label = customMeta.label.toLowerCase();
              return insts.some((i) => i.toLowerCase() === label);
            }
          }
          return true;
      }
    });
  };

  const getWeekRange = (offset = 0) => {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset * 7);
    const day = target.getDay(); // 0 is Sunday
    const start = new Date(target.getFullYear(), target.getMonth(), target.getDate() - day, 0, 0, 0, 0);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6, 23, 59, 59, 999);
    return { start, end };
  };

  const getMonthRange = (offset = 0) => {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const start = new Date(target.getFullYear(), target.getMonth(), 1, 0, 0, 0, 0);
    const end = new Date(target.getFullYear(), target.getMonth() + 1, 0, 23, 59, 59, 999);
    return { start, end };
  };

  const formatWeekLabel = (start: Date, end: Date) => {
    const startDay = start.getDate();
    const endDay = end.getDate();
    const startMonth = start.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
    const endMonth = end.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");
    const year = end.getFullYear();

    if (start.getMonth() === end.getMonth()) {
      return `${startDay} a ${endDay} de ${endMonth}. de ${year}`;
    } else {
      return `${startDay} de ${startMonth}. a ${endDay} de ${endMonth}. de ${year}`;
    }
  };

  const getWeekBadgeTitle = (offset: number) => {
    if (offset === 0) return "Semana Atual";
    if (offset === -1) return "Semana Anterior";
    if (offset === 1) return "Próxima Semana";
    if (offset < -1) return `${Math.abs(offset)} semanas atrás`;
    return `Daqui a ${offset} semanas`;
  };

  const groupSchedules = () => {
    if (viewMode === "month") {
      const { start, end } = getMonthRange(monthOffset);
      const filtered = schedules.filter((s) => {
        const safeDate = s.date.includes("T") ? s.date : `${s.date}T12:00:00`;
        const time = new Date(safeDate).getTime();
        return time >= start.getTime() && time <= end.getTime();
      });

      const monthTitle = start.toLocaleDateString("pt-BR", {
        month: "long",
        year: "numeric",
      });
      const capitalizedMonth =
        monthTitle.charAt(0).toUpperCase() + monthTitle.slice(1);

      if (filtered.length === 0) return [];

      filtered.sort((a, b) => {
        const dateA = new Date(
          a.date.includes("T") ? a.date : `${a.date}T12:00:00`
        ).getTime();
        const dateB = new Date(
          b.date.includes("T") ? b.date : `${b.date}T12:00:00`
        ).getTime();
        return dateA - dateB;
      });

      return [[capitalizedMonth, filtered]] as [string, Schedule[]][];
    } else {
      // Apresenta apenas as escalas da semana selecionada (padrão: semana atual, offset = 0)
      const { start, end } = getWeekRange(weekOffset);
      const filtered = schedules.filter((s) => {
        const safeDate = s.date.includes("T") ? s.date : `${s.date}T12:00:00`;
        const time = new Date(safeDate).getTime();
        return time >= start.getTime() && time <= end.getTime();
      });

      const key = `${start.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
      })} à ${end.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
      })}`;

      if (filtered.length === 0) return [];

      filtered.sort((a, b) => {
        const dateA = new Date(
          a.date.includes("T") ? a.date : `${a.date}T12:00:00`
        ).getTime();
        const dateB = new Date(
          b.date.includes("T") ? b.date : `${b.date}T12:00:00`
        ).getTime();
        return dateA - dateB;
      });

      return [[key, filtered]] as [string, Schedule[]][];
    }
  };

  const handleOpenMultimediaModal = async (scheduleToEdit: Schedule | null = null) => {
    await loadMultimediaConfig();
    fetchMultimediaDeptMembers();
    
    if (scheduleToEdit) {
      setEditingSchedule(scheduleToEdit);
      setMultimediaDate(scheduleToEdit.date.split("T")[0]);
      setMultimediaLocationType(scheduleToEdit.locationType || "internal");
      setMultimediaLocationName(scheduleToEdit.locationName || "");
      setMultimediaServiceId(scheduleToEdit.serviceId || "");
      setMultimediaNotes((scheduleToEdit as any).multimediaNotes || scheduleToEdit.notes || "");
      
      const pId = (scheduleToEdit as any).multimediaProfileId || "padrao";
      setSelectedMultimediaProfileId(pId);
      
      const snap = await getDoc(doc(db, "services", `multimedia_scale_config_${userData?.churchId}`));
      let activeRolesConfig = {
        pcOperator: { enabled: true, count: 2 },
        socialMediaOperator: { enabled: true, count: 1 },
        photographyOperator: { enabled: true, count: 2 },
        cameraOperator: { enabled: true, count: 1 },
      };
      if (snap.exists()) {
        const data = snap.data();
        let loadedProfiles: any[] = [];
        if (data.profiles && Array.isArray(data.profiles)) {
          loadedProfiles = data.profiles;
        } else if (data.profiles && typeof data.profiles === "object") {
          loadedProfiles = Object.entries(data.profiles).map(([profileId, pData]: [string, any]) => ({
            id: profileId,
            name: pData.name || profileId,
            roles: pData.roles,
          }));
        }
        const foundProf = loadedProfiles.find(p => p.id === pId) || loadedProfiles[0];
        if (foundProf && foundProf.roles) {
          activeRolesConfig = foundProf.roles;
        } else if (data.roles) {
          activeRolesConfig = data.roles;
        }
      }
      
      setMultimediaConfig(activeRolesConfig);

      const initialForm: Record<string, string[]> = {};
      Object.keys(activeRolesConfig).forEach((key) => {
        const dbKey = key.endsWith("s") ? key : `${key}s`;
        initialForm[dbKey] = scheduleToEdit.roles?.[dbKey] || [];
      });
      setMultimediaRolesForm(initialForm);
    } else {
      setEditingSchedule(null);
      setMultimediaDate("");
      setMultimediaLocationType("internal");
      setMultimediaLocationName("");
      setMultimediaServiceId("");
      setMultimediaNotes("");
      setSelectedMultimediaProfileId("padrao");
      
      const initialForm: Record<string, string[]> = {
        pcOperators: [],
        socialMediaOperators: [],
        photographyOperators: [],
        cameraOperators: [],
      };
      setMultimediaRolesForm(initialForm);
    }
    setIsMultimediaModalOpen(true);
  };

  const handleSelectMultimediaMember = (
    roleKey: string,
    index: number,
    memberUid: string
  ) => {
    setMultimediaRolesForm((prev) => {
      const arr = [...(prev[roleKey] || [])];
      while (arr.length <= index) {
        arr.push("");
      }
      arr[index] = arr[index] === memberUid ? "" : memberUid;
      return {
        ...prev,
        [roleKey]: arr,
      };
    });
  };

  const handleSaveMultimedia = async (e: React.FormEvent) => {
    e.preventDefault();
    setMultimediaDateError("");

    if (!canManageMultimedia) {
      setMultimediaDateError("Você não tem permissão de líder para gerenciar escalas de multimídia.");
      return;
    }

    if (multimediaLocationType === "internal" && !multimediaServiceId) {
      setMultimediaDateError("Por favor, selecione um culto para a escala interna.");
      return;
    }

    if (multimediaLocationType === "external" && !multimediaLocationName.trim()) {
      setMultimediaDateError("Por favor, digite o local da escala externa.");
      return;
    }

    // Gathering assigned members dynamically across all form fields (including custom ones)
    const customAllUids: string[] = [];
    Object.values(multimediaRolesForm).forEach((uids) => {
      if (Array.isArray(uids)) {
        customAllUids.push(...uids);
      }
    });
    const allAssignedUids = customAllUids.filter(Boolean);

    try {
      const churchId = userData?.churchId || "";
      if (!churchId) {
        setMultimediaDateError("ID da igreja não encontrado para o usuário atual.");
        return;
      }

      // Compute deterministic schedule ID based on multimedia inputs
      const scheduleId = getDeterministicScheduleId(
        churchId,
        multimediaDate,
        multimediaLocationType,
        multimediaServiceId,
        multimediaLocationName
      );

      // Atomic read-merge-write preserving worship, dance, custom roles and confirmations
      const docRef = doc(db, "schedules", scheduleId);
      const { existingData, scheduleData } = await runTransaction(db, async (tx) => {
        const docSnap = await tx.get(docRef);
        const existing = docSnap.exists() ? (docSnap.data() as any) : null;

        const mergedRoles: Record<string, any> = {
          ...(existing?.roles || {}),
        };
        Object.entries(multimediaRolesForm).forEach(([roleKey, value]) => {
          mergedRoles[roleKey] = value || [];
        });

        const mergedMembers = extractMembersFromRoles(mergedRoles);
        const preservedAttendance = pruneConfirmationsForMembers(existing, mergedMembers);

        const nextData: Record<string, any> = {
          ...(existing || {}),
          id: scheduleId,
          date: multimediaDate,
          churchId: churchId,
          bandId: existing?.bandId || "master",
          serviceId: multimediaServiceId || "",
          songs: existing?.songs || [],
          roles: mergedRoles,
          members: mergedMembers,
          notes: existing?.notes || "",
          multimediaNotes: multimediaNotes,
          locationType: multimediaLocationType,
          locationName: multimediaLocationType === "external" ? multimediaLocationName : "",
          rehearsalDate: existing?.rehearsalDate || "",
          rehearsalTime: existing?.rehearsalTime || "",
          playlist: existing?.playlist || [],
          playlistId: existing?.playlistId || "",
          multimediaProfileId: selectedMultimediaProfileId || "padrao",
          ...preservedAttendance,
          updatedAt: serverTimestamp(),
          updatedBy: user?.uid || "system",
          createdAt: existing?.createdAt || serverTimestamp(),
          createdBy: existing?.createdBy || user?.uid || "system",
        };

        tx.set(docRef, nextData);
        return { existingData: existing, scheduleData: nextData };
      });

      // Record Audit Log
      if (existingData) {
        auditUpdate(
          "Schedule",
          docRef.id,
          `Escala de Multimídia - ${multimediaDate}`,
          existingData,
          scheduleData,
          { churchId: userData?.churchId || "", departmentId: "multimidia" }
        ).catch((err) => console.warn("Audit multimedia schedule update error:", err));
      } else {
        auditCreate(
          "Schedule",
          docRef.id,
          `Escala de Multimídia - ${multimediaDate}`,
          scheduleData,
          { churchId: userData?.churchId || "", departmentId: "multimidia" }
        ).catch((err) => console.warn("Audit multimedia schedule create error:", err));
      }

      // Notifications
      try {
        const churchName = churches.find((c) => c.id === userData?.churchId)?.name || "sua igreja";
        const formattedDate = new Date(multimediaDate).toLocaleDateString("pt-BR");
        const notifTitle = existingData ? "Escala Multimídia Atualizada!" : "Nova Escala Multimídia!";
        const notifBody =
          multimediaLocationType === "external"
            ? `Você foi escalado para o evento externo de multimídia em ${multimediaLocationName} no dia ${formattedDate}.`
            : `Você foi escalado na multimídia para o culto no dia ${formattedDate} na ${churchName}.`;

        const savePromises = allAssignedUids.map(async (mid) => {
          const notifId = `notif_${Date.now()}_multimedia_${mid}`;
          return setDoc(doc(db, "notifications", notifId), {
            id: notifId,
            userId: mid,
            title: notifTitle,
            body: notifBody,
            type: "schedule",
            read: false,
            createdAt: serverTimestamp(),
          });
        });
        await Promise.all(savePromises);

        if (allAssignedUids.length > 0 && user) {
          await fetch("/api/notifications/send", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${await user.getIdToken()}`,
            },
            body: JSON.stringify({
              title: notifTitle,
              body: notifBody,
              userIds: allAssignedUids,
            }),
          });
        }
      } catch (notifErr) {
        console.warn("Could not dispatch multimedia notifications:", notifErr);
      }

      setIsMultimediaModalOpen(false);
      setEditingSchedule(null);
      fetchSchedules(); // refresh page list
    } catch (err) {
      console.error("Error saving multimedia schedule:", err);
      setMultimediaDateError("Erro ao salvar escala de multimídia.");
    }
  };

  const getMultimediaCandidates = () => {
    return members.filter((m) => {
      const isInDept = multimediaDeptMemberUids.includes(m.uid);
      const hasProfileRole = m.roles?.multimedia && m.roles.multimedia.length > 0;
      const matchesRoleStr = m.role?.toLowerCase() === "multimídia" || m.role?.toLowerCase() === "multimedia" || m.role?.toLowerCase() === "mídia" || m.role?.toLowerCase() === "midia" || m.role?.toLowerCase() === "líder de multimídia" || m.role?.toLowerCase() === "lider de multimedia";
      
      const isMultimediaUser = isInDept || hasProfileRole || matchesRoleStr;

      if (multimediaDate && teamAvailability.length > 0) {
        // Find if there is any multimedia candidate among the available individuals
        const anyMultimediaAvailable = members.some((other) => {
          const otherInDept = multimediaDeptMemberUids.includes(other.uid);
          const otherHasProfile = other.roles?.multimedia && other.roles.multimedia.length > 0;
          const otherMatchesRole = other.role?.toLowerCase() === "multimídia" || other.role?.toLowerCase() === "multimedia" || other.role?.toLowerCase() === "mídia" || other.role?.toLowerCase() === "midia" || other.role?.toLowerCase() === "líder de multimídia" || other.role?.toLowerCase() === "lider de multimedia";
          const isOtherMultimedia = otherInDept || otherHasProfile || otherMatchesRole;
          return isOtherMultimedia && teamAvailability.includes(other.uid);
        });

        if (anyMultimediaAvailable) {
          return isMultimediaUser && teamAvailability.includes(m.uid);
        }
      }
      return isMultimediaUser;
    });
  };

  const getMultimediaCandidatesForRole = (configKey: string) => {
    const baseCandidates = getMultimediaCandidates();
    return baseCandidates.filter((m) => {
      const userRoles = m.roles?.multimedia || [];
      if (configKey === "pcOperator" || configKey === "pc_operator") {
        return userRoles.includes("pc_operator") || userRoles.includes("projection_operator") || userRoles.includes("pcOperator");
      }
      if (configKey === "socialMediaOperator" || configKey === "social_media_operator") {
        return userRoles.includes("social_media_operator") || userRoles.includes("social_media_manager") || userRoles.includes("socialMediaOperator");
      }
      if (configKey === "photographyOperator" || configKey === "photography_operator") {
        return userRoles.includes("photography_operator") || userRoles.includes("media_creator") || userRoles.includes("photographyOperator");
      }
      if (configKey === "cameraOperator" || configKey === "camera_operator") {
        return userRoles.includes("camera_operator") || userRoles.includes("cameraOperator");
      }
      if (configKey === "multimedia_leader" || configKey === "multimediaLeader") {
        return userRoles.includes("multimedia_leader") || userRoles.includes("leader") || userRoles.includes("multimediaLeader");
      }
      if (configKey === "audio_operator" || configKey === "audioOperator" || configKey === "audioTech" || configKey === "audio_tech") {
        return userRoles.includes("audio_operator") || userRoles.includes("audio_tech") || userRoles.includes("audioOperator") || userRoles.includes("audioTech");
      }
      
      const camelToSnake = (str: string) => str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
      const snakeKey = camelToSnake(configKey);
      return userRoles.includes(configKey) || userRoles.includes(snakeKey);
    });
  };

  const handleOpenDanceModal = async (scheduleToEdit: Schedule | null = null) => {
    const configResult = await loadDanceConfig();
    fetchDanceDeptMembers();

    const availableRoles = configResult?.availableRoles || danceAvailableRoles;

    if (scheduleToEdit) {
      setEditingSchedule(scheduleToEdit);
      setDanceDate(scheduleToEdit.date.split("T")[0]);
      setDanceLocationType(scheduleToEdit.locationType || "internal");
      setDanceLocationName(scheduleToEdit.locationName || "");
      setDanceServiceId(scheduleToEdit.serviceId || "");
      setDanceChoreography((scheduleToEdit as any).choreography || "");
      setDanceCostume((scheduleToEdit as any).costume || "");
      setDanceNotes((scheduleToEdit as any).danceNotes || scheduleToEdit.notes || "");

      const pId = (scheduleToEdit as any).danceProfileId || configResult?.activeProfileId || "padrao";
      setSelectedDanceProfileId(pId);

      const foundProf = configResult?.loadedProfiles?.find((p: any) => p.id === pId) || configResult?.loadedProfiles?.[0];
      const activeRolesConfig = sanitizeDanceRoles(foundProf?.roles || configResult?.activeRoles, availableRoles);
      setDanceConfig(activeRolesConfig);

      const initialForm: Record<string, string[]> = {};
      Object.keys(activeRolesConfig).forEach((key) => {
        if (activeRolesConfig[key]?.enabled && (activeRolesConfig[key]?.count ?? 0) > 0) {
          const arr = (scheduleToEdit.roles as any)?.[key] || [];
          initialForm[key] = Array.isArray(arr) ? arr : (arr ? [arr] : []);
        }
      });
      setDanceRolesForm(initialForm);
    } else {
      setEditingSchedule(null);
      setDanceDate("");
      setDanceLocationType("internal");
      setDanceLocationName("");
      setDanceServiceId("");
      setDanceChoreography("");
      setDanceCostume("");
      setDanceNotes("");

      const activeProfileId = configResult?.activeProfileId || "padrao";
      setSelectedDanceProfileId(activeProfileId);

      const foundProf = configResult?.loadedProfiles?.find((p: any) => p.id === activeProfileId) || configResult?.loadedProfiles?.[0];
      const activeRolesConfig = sanitizeDanceRoles(foundProf?.roles || configResult?.activeRoles, availableRoles);
      setDanceConfig(activeRolesConfig);

      const initialForm: Record<string, string[]> = {};
      Object.keys(activeRolesConfig).forEach((key) => {
        if (activeRolesConfig[key]?.enabled && (activeRolesConfig[key]?.count ?? 0) > 0) {
          const count = activeRolesConfig[key]?.count || 1;
          initialForm[key] = Array(count).fill("");
        }
      });
      setDanceRolesForm(initialForm);
    }
    setIsDanceModalOpen(true);
  };

  const handleSelectDanceMember = (
    roleKey: string,
    index: number,
    memberUid: string
  ) => {
    setDanceRolesForm((prev) => {
      const next = { ...prev };
      const currentRoleSlots = [...(next[roleKey] || [])];
      while (currentRoleSlots.length <= index) {
        currentRoleSlots.push("");
      }

      // If already assigned to this slot, unassign
      if (currentRoleSlots[index] === memberUid) {
        currentRoleSlots[index] = "";
        next[roleKey] = currentRoleSlots;
        return next;
      }

      // If member is assigned in another slot, remove from that slot to prevent duplication
      Object.keys(next).forEach((rKey) => {
        if (Array.isArray(next[rKey])) {
          next[rKey] = next[rKey].map((uid, i) => {
            if (rKey === roleKey && i === index) return uid;
            return uid === memberUid ? "" : uid;
          });
        }
      });

      currentRoleSlots[index] = memberUid;
      next[roleKey] = currentRoleSlots;
      return next;
    });
  };

  const handleSaveDance = async (e: React.FormEvent) => {
    e.preventDefault();
    setDanceDateError("");

    if (!canManageDance) {
      setDanceDateError("Você não tem permissão para gerenciar escalas de dança.");
      return;
    }

    if (danceLocationType === "internal" && !danceServiceId) {
      setDanceDateError("Por favor, selecione um culto para a escala interna.");
      return;
    }

    if (danceLocationType === "external" && !danceLocationName.trim()) {
      setDanceDateError("Por favor, digite o local da escala externa.");
      return;
    }

    const customAllUids: string[] = [];
    Object.values(danceRolesForm).forEach((uids) => {
      if (Array.isArray(uids)) {
        customAllUids.push(...uids);
      }
    });
    const allAssignedUids = customAllUids.filter(Boolean);

    try {
      const churchId = userData?.churchId || "";
      if (!churchId) {
        setDanceDateError("ID da igreja não encontrado para o usuário atual.");
        return;
      }

      const scheduleId = getDeterministicScheduleId(
        churchId,
        danceDate,
        danceLocationType,
        danceServiceId,
        danceLocationName
      );

      const docRef = doc(db, "schedules", scheduleId);
      const { existingData, scheduleData } = await runTransaction(db, async (tx) => {
        const docSnap = await tx.get(docRef);
        const existing = docSnap.exists() ? (docSnap.data() as any) : null;

        // Preserve existing worship, multimedia, and custom roles
        const mergedRoles: Record<string, any> = {
          ...(existing?.roles || {}),
        };
        Object.entries(danceRolesForm).forEach(([roleKey, value]) => {
          mergedRoles[roleKey] = value || [];
        });

        const mergedMembers = extractMembersFromRoles(mergedRoles);
        const preservedAttendance = pruneConfirmationsForMembers(existing, mergedMembers);

        const nextData: Record<string, any> = {
          ...(existing || {}),
          id: scheduleId,
          date: danceDate,
          churchId: churchId,
          bandId: existing?.bandId || "master",
          serviceId: danceServiceId || "",
          songs: existing?.songs || [],
          roles: mergedRoles,
          members: mergedMembers,
          notes: existing?.notes || "",
          multimediaNotes: existing?.multimediaNotes || "",
          danceNotes: danceNotes,
          choreography: danceChoreography,
          costume: danceCostume,
          locationType: danceLocationType,
          locationName: danceLocationType === "external" ? danceLocationName : "",
          rehearsalDate: existing?.rehearsalDate || "",
          rehearsalTime: existing?.rehearsalTime || "",
          playlist: existing?.playlist || [],
          playlistId: existing?.playlistId || "",
          danceProfileId: selectedDanceProfileId || "padrao",
          ...preservedAttendance,
          updatedAt: serverTimestamp(),
          updatedBy: user?.uid || "system",
          createdAt: existing?.createdAt || serverTimestamp(),
          createdBy: existing?.createdBy || user?.uid || "system",
        };

        tx.set(docRef, nextData);
        return { existingData: existing, scheduleData: nextData };
      });

      // Record Audit Log
      if (existingData) {
        auditUpdate(
          "Schedule",
          docRef.id,
          `Escala de Dança - ${danceDate}`,
          existingData,
          scheduleData,
          { churchId: userData?.churchId || "", departmentId: "danca" }
        ).catch((err) => console.warn("Audit dance schedule update error:", err));
      } else {
        auditCreate(
          "Schedule",
          docRef.id,
          `Escala de Dança - ${danceDate}`,
          scheduleData,
          { churchId: userData?.churchId || "", departmentId: "danca" }
        ).catch((err) => console.warn("Audit dance schedule create error:", err));
      }

      // Notification
      try {
        const churchName = churches.find((c) => c.id === userData?.churchId)?.name || "sua igreja";
        const formattedDate = new Date(danceDate).toLocaleDateString("pt-BR");
        const notifTitle = existingData ? "Escala de Dança Atualizada!" : "Nova Escala de Dança!";
        const notifBody =
          danceLocationType === "external"
            ? `Você foi escalado(a) para apresentação de dança em ${danceLocationName} no dia ${formattedDate}.`
            : `Você foi escalado(a) no Ministério de Dança para o culto no dia ${formattedDate} na ${churchName}.`;

        if (allAssignedUids.length > 0 && user) {
          await fetch("/api/notifications/send", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${await user.getIdToken()}`,
            },
            body: JSON.stringify({
              title: notifTitle,
              body: notifBody,
              userIds: allAssignedUids,
            }),
          });
        }
      } catch (notifErr) {
        console.warn("Could not dispatch dance notifications:", notifErr);
      }

      setIsDanceModalOpen(false);
      setEditingSchedule(null);
      fetchSchedules();
    } catch (err) {
      console.error("Error saving dance schedule:", err);
      setDanceDateError("Erro ao salvar escala de dança.");
    }
  };

  const getDanceCandidates = () => {
    return members.filter((m) => {
      const isInDept = danceDeptMemberUids.includes(m.uid);
      const hasProfileRole = m.roles?.dance && m.roles.dance.length > 0;
      const hasStyles = m.danceStyles && m.danceStyles.length > 0;
      const matchesRoleStr =
        m.role?.toLowerCase().includes("dança") ||
        m.role?.toLowerCase().includes("danca") ||
        m.role?.toLowerCase().includes("bailarin") ||
        m.role?.toLowerCase().includes("coreógraf") ||
        m.role?.toLowerCase().includes("coreograf");

      const isDanceUser = isInDept || hasProfileRole || hasStyles || matchesRoleStr;

      if (danceDate && teamAvailability.length > 0) {
        const anyDanceAvailable = members.some((other) => {
          const otherInDept = danceDeptMemberUids.includes(other.uid);
          const otherHasRole = other.roles?.dance && other.roles.dance.length > 0;
          const otherStyles = other.danceStyles && other.danceStyles.length > 0;
          const otherMatches =
            other.role?.toLowerCase().includes("dança") ||
            other.role?.toLowerCase().includes("danca");
          const isOtherDance = otherInDept || otherHasRole || otherStyles || otherMatches;
          return isOtherDance && teamAvailability.includes(other.uid);
        });

        if (anyDanceAvailable) {
          return isDanceUser && teamAvailability.includes(m.uid);
        }
      }
      return isDanceUser;
    });
  };

  const getDanceCandidatesForRole = (configKey: string) => {
    const baseCandidates = getDanceCandidates();
    return baseCandidates.filter((m) => {
      const userRoles = m.roles?.dance || [];
      if (configKey === "danceLeader" || configKey === "leader" || configKey === "dance_leader") {
        return (
          userRoles.includes("leader") ||
          userRoles.includes("dance_leader") ||
          userRoles.includes("danceLeader") ||
          m.role?.toLowerCase().includes("líder") ||
          true
        );
      }
      if (configKey === "choreographer") {
        return (
          userRoles.includes("choreographer") ||
          userRoles.includes("coreografo") ||
          userRoles.includes("leader") ||
          true
        );
      }
      if (configKey === "costume") {
        return (
          userRoles.includes("costume") ||
          userRoles.includes("figurino") ||
          true
        );
      }
      if (configKey === "rehearsalDirector") {
        return (
          userRoles.includes("rehearsal_director") ||
          userRoles.includes("rehearsalDirector") ||
          userRoles.includes("leader") ||
          true
        );
      }
      return true;
    });
  };

  const isDanceMemberQualifiedForRole = (member: Member, configKey: string) => {
    const userRoles = member.roles?.dance || [];
    if (configKey === "danceLeader" || configKey === "leader" || configKey === "dance_leader") {
      return (
        userRoles.includes("leader") ||
        userRoles.includes("dance_leader") ||
        userRoles.includes("danceLeader") ||
        Boolean(member.role?.toLowerCase().includes("líder")) ||
        Boolean(member.role?.toLowerCase().includes("lider"))
      );
    }
    if (configKey === "choreographer") {
      return (
        userRoles.includes("choreographer") ||
        userRoles.includes("coreografo") ||
        userRoles.includes("leader") ||
        Boolean(member.role?.toLowerCase().includes("coreógraf")) ||
        Boolean(member.role?.toLowerCase().includes("coreograf"))
      );
    }
    if (configKey === "costume") {
      return (
        userRoles.includes("costume") ||
        userRoles.includes("figurino")
      );
    }
    if (configKey === "rehearsalDirector") {
      return (
        userRoles.includes("rehearsal_director") ||
        userRoles.includes("rehearsalDirector") ||
        userRoles.includes("leader")
      );
    }
    if (configKey === "dancers") {
      return true;
    }
    return userRoles.includes(configKey);
  };

  const getDanceRoleLabel = (roleKey: string) => {
    const standardMap: Record<string, string> = {
      danceLeader: "Líder / Ministrante",
      rehearsalDirector: "Diretor(a) de Ensaio",
    };
    if (standardMap[roleKey]) return standardMap[roleKey];
    if (danceCustomRoleMetadata[roleKey]?.label) return danceCustomRoleMetadata[roleKey].label;
    return roleKey;
  };

  const getMemberAllocatedSlot = (memberUid: string) => {
    for (const [roleKey, uids] of Object.entries(danceRolesForm)) {
      if (Array.isArray(uids)) {
        const idx = uids.indexOf(memberUid);
        if (idx !== -1) {
          const roleTitle = getDanceRoleLabel(roleKey);
          return { roleKey, index: idx, roleTitle };
        }
      }
    }
    return null;
  };

  const handleClearDanceSlot = (roleKey: string, index: number) => {
    setDanceRolesForm((prev) => {
      const arr = [...(prev[roleKey] || [])];
      if (arr.length > index) {
        arr[index] = "";
      }
      return {
        ...prev,
        [roleKey]: arr,
      };
    });
  };

  const handleClearDanceSlots = () => {
    setDanceRolesForm((prev) => {
      const cleared: Record<string, string[]> = {};
      Object.keys(prev).forEach((key) => {
        cleared[key] = (prev[key] || []).map(() => "");
      });
      return cleared;
    });
    setDanceActionFeedback({
      message: "Todas as vagas da escala de dança foram desmarcadas.",
      type: "info",
    });
  };

  const handleAutoAllocateDance = () => {
    const rolesToDisplay = getDanceRolesToDisplay();
    if (rolesToDisplay.length === 0) {
      setDanceActionFeedback({
        message: "Nenhuma função de dança está habilitada no perfil atual.",
        type: "warning",
      });
      return;
    }

    const priorityOrder = ["danceLeader", "choreographer", "costume", "rehearsalDirector", "dancers"];
    const sortedRoles = [...rolesToDisplay].sort((a, b) => {
      const aIdx = priorityOrder.indexOf(a.configKey);
      const bIdx = priorityOrder.indexOf(b.configKey);
      const aVal = aIdx === -1 ? 99 : aIdx;
      const bVal = bIdx === -1 ? 99 : bIdx;
      return aVal - bVal;
    });

    const allocatedUids = new Set<string>();
    const newForm: Record<string, string[]> = {};

    rolesToDisplay.forEach((r) => {
      const count = danceConfig[r.configKey]?.count || 1;
      newForm[r.key] = Array.from({ length: count }, () => "");
    });

    let totalAllocated = 0;

    sortedRoles.forEach((role) => {
      const count = danceConfig[role.configKey]?.count || 1;
      const candidates = getDanceCandidates();

      const sortedCandidates = [...candidates].sort((a, b) => {
        const aAvail = teamAvailability.includes(a.uid) ? 1 : 0;
        const bAvail = teamAvailability.includes(b.uid) ? 1 : 0;
        if (aAvail !== bAvail) return bAvail - aAvail;

        const aQual = isDanceMemberQualifiedForRole(a, role.configKey) ? 1 : 0;
        const bQual = isDanceMemberQualifiedForRole(b, role.configKey) ? 1 : 0;
        if (aQual !== bQual) return bQual - aQual;

        return (a.name || "").localeCompare(b.name || "");
      });

      for (let idx = 0; idx < count; idx++) {
        const candidate = sortedCandidates.find((c) => !allocatedUids.has(c.uid));
        if (candidate) {
          newForm[role.key][idx] = candidate.uid;
          allocatedUids.add(candidate.uid);
          totalAllocated++;
        }
      }
    });

    setDanceRolesForm(newForm);
    setDanceActionFeedback({
      message: `Alocação automática concluída! ${totalAllocated} integrante${totalAllocated !== 1 ? "s" : ""} alocado${totalAllocated !== 1 ? "s" : ""} de acordo com perfil e disponibilidades.`,
      type: "success",
    });
  };

  const handleSelectDanceService = (serviceId: string) => {
    setDanceServiceId(serviceId);
    if (!serviceId) return;
    const srv = services.find((s) => s.id === serviceId);
    if (!srv) return;

    const serviceNameLower = srv.name.toLowerCase();
    const matchingProfile = danceProfiles.find((p) => {
      const pNameLower = p.name.toLowerCase();
      return (
        serviceNameLower.includes(pNameLower) ||
        pNameLower.includes(serviceNameLower) ||
        (serviceNameLower.includes("domingo") && pNameLower.includes("domingo")) ||
        (serviceNameLower.includes("jovem") && (pNameLower.includes("jovem") || pNameLower.includes("jovens"))) ||
        (serviceNameLower.includes("quarta") && pNameLower.includes("quarta"))
      );
    });

    if (matchingProfile && matchingProfile.id !== selectedDanceProfileId) {
      handleSelectDanceProfile(matchingProfile.id);
      setDanceActionFeedback({
        message: `Perfil "${matchingProfile.name}" aplicado automaticamente para o culto selecionado.`,
        type: "info",
      });
    }
  };

  const totalDanceConfiguredSlots = useMemo(() => {
    return getDanceRolesToDisplay().reduce((acc, r) => acc + (danceConfig[r.configKey]?.count || 1), 0);
  }, [danceConfig, danceCustomRoleMetadata, danceAvailableRoles]);

  const totalDanceFilledSlots = useMemo(() => {
    return Object.values(danceRolesForm).reduce(
      (acc, arr) => acc + (Array.isArray(arr) ? arr.filter(Boolean).length : 0),
      0
    );
  }, [danceRolesForm]);

  const groupedData = groupSchedules();
  const currentWeekRange = getWeekRange(weekOffset);
  const currentMonthDate = new Date(
    new Date().getFullYear(),
    new Date().getMonth() + monthOffset,
    1
  );
  const currentMonthLabel = currentMonthDate.toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  const currentYear = currentMonthDate.getFullYear();
  const currentMonth = currentMonthDate.getMonth();
  const firstDayOfWeek = new Date(currentYear, currentMonth, 1).getDay();
  const totalDaysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();

  const handleDayClick = (dayNumber: number) => {
    const dateString = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-${String(dayNumber).padStart(2, "0")}`;
    const daySchedules = schedules.filter(
      (s) => s.date.split("T")[0] === dateString
    );

    if (daySchedules.length === 1) {
      setSelectedScheduleForView(daySchedules[0]);
    } else if (daySchedules.length > 1) {
      setDayMultipleSchedulesModal({
        dateStr: dateString,
        dayNumber,
        schedules: daySchedules,
      });
    } else {
      setDayEmptyModal({
        dateStr: dateString,
        dayNumber,
      });
    }
  };
  const schedulesCountInPeriod = groupedData.reduce(
    (acc, curr) => acc + curr[1].length,
    0
  );

  // Mapa em tempo real de detecção de conflitos entre ministérios para o mesmo dia e período
  const scheduleConflictsMap = useMemo(() => {
    return detectAllScheduleConflicts(schedules, services, members);
  }, [schedules, services, members]);

  const isSuperUser = userData?.super_admin === true;

  const hasWorshipLeader = userData?.roles?.worship?.includes("leader");
  const hasMultimediaLeader = userData?.roles?.multimedia?.includes("leader");
  const hasDanceLeader = userData?.roles?.dance?.includes("leader") || userData?.roles?.dance?.includes("dance_leader");

  const canManageWorship =
    isSuperUser ||
    hasWorshipLeader ||
    (userData?.role === "líder" && !hasMultimediaLeader && !hasDanceLeader);

  const canManageMultimedia =
    isSuperUser ||
    hasMultimediaLeader ||
    (userData?.role === "líder" && !hasWorshipLeader && !hasDanceLeader);

  const canManageDance =
    isSuperUser ||
    hasDanceLeader ||
    (userData?.role === "líder" && !hasWorshipLeader && !hasMultimediaLeader);

  const viewSchedule = selectedScheduleForView;
  const isDanceScale = viewSchedule
    ? activeTab === "dance" ||
      viewSchedule.ministry === "dance" ||
      Boolean(
        (viewSchedule.roles as any)?.danceLeader ||
        (viewSchedule.roles as any)?.dancers ||
        (viewSchedule as any).choreography
      )
    : false;
  const isMultimediaScale = viewSchedule
    ? activeTab === "multimedia" ||
      viewSchedule.ministry === "multimedia" ||
      Boolean(
        (viewSchedule.roles as any)?.pcOperators ||
        (viewSchedule.roles as any)?.socialMediaOperators ||
        (viewSchedule as any)?.cameraOperators ||
        (viewSchedule as any)?.photographyOperators ||
        (viewSchedule as any).multimediaNotes
      )
    : false;
  const isWorshipScale = viewSchedule
    ? (!isDanceScale && !isMultimediaScale) || activeTab === "worship" || viewSchedule.ministry === "worship"
    : true;
  const viewSafeDate = viewSchedule ? (viewSchedule.date.includes("T") ? viewSchedule.date : `${viewSchedule.date}T12:00:00`) : "";
  const viewServiceName = viewSchedule && viewSchedule.serviceId ? services.find((s) => s.id === viewSchedule.serviceId)?.name : null;
  const viewChurchName = viewSchedule ? (churches.find((c) => c.id === viewSchedule.churchId)?.name || "Igreja") : "";

  // Busca escala complementar de multimídia caso esteja vinculada ou em outro documento do mesmo culto/dia
  const matchingMultimediaSchedule = viewSchedule
    ? schedules.find(
        (s) =>
          s.id !== viewSchedule.id &&
          s.churchId === viewSchedule.churchId &&
          s.date.split("T")[0] === viewSchedule.date.split("T")[0] &&
          (s.serviceId === viewSchedule.serviceId || (!s.serviceId && !viewSchedule.serviceId))
      )
    : null;

  const mergedMediaRoles = viewSchedule
    ? {
        ...(matchingMultimediaSchedule?.roles || {}),
        ...(viewSchedule.roles || {}),
      }
    : {};

  const getMediaRolesForDisplay = () => {
    const standardMediaRoles = [
      {
        title: "Som & Áudio",
        keys: ["audioTech", "audioOperator", "audioOperators", "soundTech", "audio"],
        configKey: "audioOperator",
        icon: Volume2,
        color: "text-amber-500 dark:text-amber-400",
        bgBadge: "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200/60 dark:border-amber-900/40",
      },
      {
        title: "Projeção & Telão (PC)",
        keys: ["projectionOperator", "pcOperators", "pcOperator"],
        configKey: "pcOperator",
        icon: Monitor,
        color: "text-blue-500 dark:text-blue-400",
        bgBadge: "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200/60 dark:border-blue-900/40",
      },
      {
        title: "Redes Sociais & Transmissão",
        keys: ["socialMediaManager", "socialMediaOperators", "socialMediaOperator"],
        configKey: "socialMediaOperator",
        icon: Share2,
        color: "text-emerald-500 dark:text-emerald-400",
        bgBadge: "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/60 dark:border-emerald-900/40",
      },
      {
        title: "Fotografia & Filmagem",
        keys: ["photographyOperators", "photographyOperator"],
        configKey: "photographyOperator",
        icon: Camera,
        color: "text-rose-500 dark:text-rose-400",
        bgBadge: "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/60 dark:border-rose-900/40",
      },
      {
        title: "Operador de Câmera (Corte)",
        keys: ["cameraOperators", "cameraOperator", "mediaCreator"],
        configKey: "cameraOperator",
        icon: Video,
        color: "text-indigo-500 dark:text-indigo-400",
        bgBadge: "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border-indigo-200/60 dark:border-indigo-900/40",
      },
    ];

    const customRolesList: typeof standardMediaRoles = [];
    Object.keys(multimediaConfig).forEach((configKey) => {
      const isKnown = [
        "audioOperator", "audioTech", "pcOperator", "projectionOperator",
        "socialMediaOperator", "photographyOperator", "cameraOperator"
      ].includes(configKey);
      if (!isKnown) {
        const cfg = multimediaConfig[configKey];
        if (cfg && cfg.enabled) {
          const meta = multimediaCustomRoleMetadata[configKey] || { label: configKey };
          const pluralKey = configKey.endsWith("s") ? configKey : `${configKey}s`;
          customRolesList.push({
            title: meta.label || configKey,
            keys: [configKey, pluralKey],
            configKey: configKey,
            icon: Sliders,
            color: "text-purple-500 dark:text-purple-400",
            bgBadge: "bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200/60 dark:border-purple-900/40",
          });
        }
      }
    });

    return [...standardMediaRoles, ...customRolesList];
  };

  const getMediaUids = (keys: string[]) => {
    const list: string[] = [];
    keys.forEach((k) => {
      const val = (mergedMediaRoles as any)?.[k];
      if (Array.isArray(val)) {
        val.forEach((id) => {
          if (id && typeof id === "string" && !list.includes(id)) {
            list.push(id);
          }
        });
      } else if (val && typeof val === "string" && val.trim() && !list.includes(val)) {
        list.push(val.trim());
      }
    });
    return list;
  };

  // Dance Scale display helpers
  const matchingDanceSchedule = viewSchedule
    ? schedules.find(
        (s) =>
          s.id !== viewSchedule.id &&
          s.churchId === viewSchedule.churchId &&
          s.date.split("T")[0] === viewSchedule.date.split("T")[0] &&
          (s.serviceId === viewSchedule.serviceId || (!s.serviceId && !viewSchedule.serviceId)) &&
          Boolean((s.roles as any)?.danceLeader || (s.roles as any)?.dancers || (s as any).choreography)
      )
    : null;

  // Busca a escala do Ministério de Louvor do mesmo dia e mesmo culto para que a dança tenha acesso à playlist completa
  const matchingWorshipSchedule = viewSchedule
    ? schedules.find((s) => {
        if (s.id === viewSchedule.id) return false;
        if (s.churchId !== viewSchedule.churchId) return false;
        const sDate = s.date ? s.date.split("T")[0] : "";
        const vDate = viewSchedule.date ? viewSchedule.date.split("T")[0] : "";
        if (sDate !== vDate) return false;

        // Se ambos têm culto/serviço especificado, deve coincidir o culto do mesmo dia
        if (viewSchedule.serviceId && s.serviceId && s.serviceId !== viewSchedule.serviceId) {
          return false;
        }

        // Deve conter músicas, playlist ou funções do Ministério de Louvor
        const hasSongs = (s.songs && s.songs.length > 0) || (s.playlist && s.playlist.length > 0);
        const hasWorshipRoles = Boolean(
          s.roles?.mainMinister ||
          s.roles?.keyboardist ||
          s.roles?.drummer ||
          s.roles?.acousticGuitarist ||
          s.roles?.bassist ||
          s.roles?.soprano ||
          s.roles?.contralto ||
          (s.bandId && s.bandId !== "master")
        );
        return hasSongs || hasWorshipRoles || s.ministry === "worship" || (!s.ministry && !s.roles?.dancers);
      }) ||
      schedules.find((s) => {
        if (s.id === viewSchedule.id) return false;
        if (s.churchId !== viewSchedule.churchId) return false;
        const sDate = s.date ? s.date.split("T")[0] : "";
        const vDate = viewSchedule.date ? viewSchedule.date.split("T")[0] : "";
        if (sDate !== vDate) return false;
        return (s.songs && s.songs.length > 0) || (s.playlist && s.playlist.length > 0);
      })
    : null;

  // Fonte de louvor do mesmo dia: escala complementar de louvor ou a própria escala atual se já contiver músicas cadastradas
  const worshipScheduleForDay =
    matchingWorshipSchedule ||
    (viewSchedule &&
     ((viewSchedule.songs && viewSchedule.songs.length > 0) ||
      (viewSchedule.playlist && viewSchedule.playlist.length > 0) ||
      viewSchedule.roles?.mainMinister ||
      viewSchedule.rehearsalDate)
      ? viewSchedule
      : null);

  const danceWorshipPlaylistIds: string[] = Array.from(
    new Set([
      ...(worshipScheduleForDay?.playlist || []),
      ...(viewSchedule?.playlist || []),
    ])
  ).filter(Boolean);

  const danceWorshipRepertoireIds: string[] = Array.from(
    new Set([
      ...(worshipScheduleForDay?.songs || []),
      ...(viewSchedule?.songs || []),
    ])
  ).filter(Boolean);

  const allWorshipSongIdsForDance: string[] = Array.from(
    new Set([...danceWorshipPlaylistIds, ...danceWorshipRepertoireIds])
  ).filter(Boolean);

  const worshipMinisterUid = worshipScheduleForDay?.roles?.mainMinister;
  const worshipMinisterName = worshipMinisterUid
    ? members.find((m) => m.uid === worshipMinisterUid)?.name
    : null;

  const worshipBandName = worshipScheduleForDay?.bandId && worshipScheduleForDay.bandId !== "master"
    ? bands.find((b) => b.id === worshipScheduleForDay.bandId)?.name
    : "Ministério de Louvor";

  const filteredDanceWorshipSongIds = allWorshipSongIdsForDance.filter((id) => {
    if (!dancePlaylistSearchTerm.trim()) return true;
    const s = songs.find((song) => song.id === id) || personalSongs.find((song) => song.id === id);
    const term = dancePlaylistSearchTerm.toLowerCase();
    return (
      (s?.title && s.title.toLowerCase().includes(term)) ||
      (s?.artist && s.artist.toLowerCase().includes(term)) ||
      (s?.key && s.key.toLowerCase().includes(term))
    );
  });

  const handleCopyDancePlaylist = () => {
    if (allWorshipSongIdsForDance.length === 0) return;
    const lines = allWorshipSongIdsForDance.map((id, idx) => {
      const s = songs.find((song) => song.id === id) || personalSongs.find((song) => song.id === id);
      const title = s?.title || `Música ${idx + 1}`;
      const artist = s?.artist ? ` - ${s.artist}` : "";
      const key = s?.key ? ` (Tom: ${s.key})` : "";
      return `${idx + 1}. ${title}${artist}${key}`;
    });
    const cultDateFormatted = new Date(viewSafeDate).toLocaleDateString("pt-BR", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });
    const text = `🩰 *Playlist do Louvor para a Dança*\n📅 *Culto:* ${cultDateFormatted}${viewServiceName ? ` (${viewServiceName})` : ""}\n🏛️ *Igreja:* ${viewChurchName}\n\n*Músicas do Louvor para Estudo e Ensaio da Dança:*\n${lines.join("\n")}\n\n✨ _Todas as integrantes da dança devem ensaiar para ministrar durante o período de louvor._`;
    navigator.clipboard.writeText(text);
    setCopiedDancePlaylist(true);
    setTimeout(() => setCopiedDancePlaylist(false), 2000);
  };

  const mergedDanceRoles = viewSchedule
    ? {
        ...(matchingDanceSchedule?.roles || {}),
        ...(viewSchedule.roles || {}),
      }
    : {};

  const getDanceRolesForDisplay = () => {
    const standardDanceRoles = [
      {
        title: "Líder / Ministrante",
        keys: ["danceLeader", "leader", "dance_leader"],
        configKey: "danceLeader",
        icon: BallerinaIcon,
        color: "text-rose-500 dark:text-rose-400",
        bgBadge: "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/60 dark:border-rose-900/40",
      },
      {
        title: "Dançarinos(as)",
        keys: ["dancers", "dancer", "bailarinos", "bailarinas"],
        configKey: "dancers",
        icon: Users,
        color: "text-pink-500 dark:text-pink-400",
        bgBadge: "bg-pink-50 dark:bg-pink-950/40 text-pink-700 dark:text-pink-300 border-pink-200/60 dark:border-pink-900/40",
      },
      {
        title: "Coreógrafo(a)",
        keys: ["choreographer", "coreografo"],
        configKey: "choreographer",
        icon: Sparkles,
        color: "text-purple-500 dark:text-purple-400",
        bgBadge: "bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200/60 dark:border-purple-900/40",
      },
      {
        title: "Figurino",
        keys: ["costume", "figurino"],
        configKey: "costume",
        icon: Tag,
        color: "text-amber-500 dark:text-amber-400",
        bgBadge: "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200/60 dark:border-amber-900/40",
      },
      {
        title: "Diretor(a) de Ensaio",
        keys: ["rehearsalDirector", "rehearsal_director"],
        configKey: "rehearsalDirector",
        icon: Clock,
        color: "text-blue-500 dark:text-blue-400",
        bgBadge: "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200/60 dark:border-blue-900/40",
      },
    ];

    const customRolesList: typeof standardDanceRoles = [];
    Object.keys(danceConfig).forEach((configKey) => {
      const isKnown = [
        "danceLeader", "dancers", "choreographer", "costume", "rehearsalDirector"
      ].includes(configKey);
      if (!isKnown && (danceAvailableRoles.length === 0 || danceAvailableRoles.includes(configKey))) {
        const cfg = danceConfig[configKey];
        if (cfg && cfg.enabled) {
          const meta = danceCustomRoleMetadata[configKey] || { label: configKey };
          customRolesList.push({
            title: meta.label || configKey,
            keys: [configKey, `${configKey}s`],
            configKey: configKey,
            icon: Sliders,
            color: "text-rose-500 dark:text-rose-400",
            bgBadge: "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/60 dark:border-rose-900/40",
          });
        }
      }
    });

    return [...standardDanceRoles, ...customRolesList];
  };

  const getDanceUids = (keys: string[]) => {
    const list: string[] = [];
    keys.forEach((k) => {
      const val = (mergedDanceRoles as any)?.[k];
      if (Array.isArray(val)) {
        val.forEach((id) => {
          if (id && typeof id === "string" && !list.includes(id)) {
            list.push(id);
          }
        });
      } else if (val && typeof val === "string" && val.trim() && !list.includes(val)) {
        list.push(val.trim());
      }
    });
    return list;
  };

  // Verificação de permissão para Lançar Presença de todos os integrantes:
  // Disponível EXCLUSIVAMENTE para o Líder do Ministério e para o Ministro de Louvor da respectiva escala.
  const isScheduleMinistryLeader = Boolean(
    isSuperUser ||
    userData?.role === "admin" ||
    userData?.role === "líder" ||
    (isDanceScale
      ? canManageDance || hasDanceLeader
      : isMultimediaScale
      ? canManageMultimedia || hasMultimediaLeader
      : canManageWorship || hasWorshipLeader)
  );

  const isScaleWorshipMinister = Boolean(
    (viewSchedule?.roles?.mainMinister && viewSchedule.roles.mainMinister === user?.uid) ||
    (worshipScheduleForDay?.roles?.mainMinister && worshipScheduleForDay.roles.mainMinister === user?.uid)
  );

  const canLaunchScheduleAttendance = isScheduleMinistryLeader || isScaleWorshipMinister;

  // Lista consolidada de UIDs de todos os integrantes da escala visualizada
  const viewScheduleMemberUids = useMemo(() => {
    if (!viewSchedule) return [];
    const uids = new Set<string>();

    if (Array.isArray(viewSchedule.members)) {
      viewSchedule.members.forEach((m) => {
        if (typeof m === "string" && m.trim()) uids.add(m.trim());
      });
    }

    if (viewSchedule.roles && typeof viewSchedule.roles === "object") {
      Object.values(viewSchedule.roles).forEach((val) => {
        if (Array.isArray(val)) {
          val.forEach((id) => {
            if (typeof id === "string" && id.trim()) uids.add(id.trim());
          });
        } else if (typeof val === "string" && val.trim()) {
          uids.add(val.trim());
        }
      });
    }

    return Array.from(uids);
  }, [viewSchedule]);

  const isMemberConfirmed = (s: Schedule | null, uid: string) => {
    if (!s || !uid) return false;
    return Boolean(
      (s as any).confirmedMembers?.includes(uid) ||
      (s as any).confirmations?.[uid]?.status === "confirmed"
    );
  };

  const isMemberDeclined = (s: Schedule | null, uid: string) => {
    if (!s || !uid) return false;
    return Boolean(
      (s as any).declinedMembers?.includes(uid) ||
      (s as any).confirmations?.[uid]?.status === "declined"
    );
  };

  const handleLaunchAllAttendance = async () => {
    if (!viewSchedule || !user || !canLaunchScheduleAttendance) return;
    const targetUids = viewScheduleMemberUids;
    if (targetUids.length === 0) {
      setBulkPresenceFeedback({
        type: "error",
        message: "Nenhum integrante cadastrado nesta escala para confirmar presença.",
      });
      setTimeout(() => setBulkPresenceFeedback(null), 4000);
      return;
    }

    setIsBulkConfirmingAttendance(true);
    try {
      const nowStr = new Date().toISOString();
      const roleTitle = isScaleWorshipMinister ? "Ministro de Louvor" : "Líder do Ministério";
      const actorName = userData?.name || user.displayName || roleTitle;

      const newConfirmations = { ...((viewSchedule as any).confirmations || {}) };
      const updatePayload: Record<string, any> = {
        confirmedMembers: targetUids,
        declinedMembers: [],
      };

      targetUids.forEach((uid) => {
        const mObj = members.find((m) => m.uid === uid);
        const mName = mObj?.name || "Integrante";
        const confData = {
          status: "confirmed",
          confirmedAt: nowStr,
          userName: mName,
          confirmedBy: actorName,
          confirmedByUid: user.uid,
          confirmedByRole: roleTitle,
          note: `Presença lançada pelo ${roleTitle} (${actorName})`,
        };
        newConfirmations[uid] = confData;
        updatePayload[`confirmations.${uid}`] = confData;
      });

      await updateDoc(doc(db, "schedules", viewSchedule.id), updatePayload);

      setSelectedScheduleForView((prev) => {
        if (!prev || prev.id !== viewSchedule.id) return prev;
        return {
          ...prev,
          confirmations: newConfirmations,
          confirmedMembers: targetUids,
          declinedMembers: [],
        } as any;
      });

      auditUpdate(
        "Schedule",
        viewSchedule.id,
        `Lançamento Geral de Presença (${targetUids.length} integrantes) - ${viewSchedule.date}`,
        { confirmedMembers: (viewSchedule as any).confirmedMembers || [] },
        { confirmedMembers: targetUids, confirmedBy: actorName, role: roleTitle },
        { churchId: viewSchedule.churchId, departmentId: viewSchedule.ministry || null }
      ).catch((err) => console.warn("Audit bulk attendance log error:", err));

      setBulkPresenceFeedback({
        type: "success",
        message: `Presença lançada com sucesso para todos os ${targetUids.length} integrantes!`,
      });
      setTimeout(() => setBulkPresenceFeedback(null), 4500);
    } catch (error) {
      console.error("Erro ao lançar presença geral:", error);
      setBulkPresenceFeedback({
        type: "error",
        message: "Erro ao atualizar presenças no banco de dados. Tente novamente.",
      });
      setTimeout(() => setBulkPresenceFeedback(null), 4500);
    } finally {
      setIsBulkConfirmingAttendance(false);
    }
  };

  const getScheduleMemberRoles = (schedule: Schedule | null, uid: string): string[] => {
    if (!schedule || !uid) return [];
    const assignedRoles: string[] = [];

    const roleLabelsMap: Record<string, string> = {
      mainMinister: "Ministro de Louvor",
      soprano: "Soprano",
      contralto: "Contralto",
      mezzoSoprano: "Mezzo",
      baritone: "Tenor/Barítono",
      keyboardist: "Teclado",
      acousticGuitarist: "Violão",
      electricGuitarist: "Guitarra",
      bassist: "Baixo",
      drummer: "Bateria",
      audioTech: "Som / Áudio",
      projectionOperator: "Projeção",
      mediaCreator: "Mídia / Câmeras",
      socialMediaManager: "Social Media",
      pcOperators: "Operador de PC",
      cameraOperators: "Câmera",
      photographyOperators: "Fotografia",
      socialMediaOperators: "Social Media",
    };

    if (schedule.roles && typeof schedule.roles === "object") {
      Object.entries(schedule.roles).forEach(([key, val]) => {
        let baseKey = key;
        let suffix = "";
        const match = key.match(/_(\d+)$/);
        if (match) {
          suffix = ` ${match[1]}`;
          baseKey = key.replace(/_\d+$/, "");
        }

        const label =
          roleLabelsMap[baseKey] ||
          customRoleMetadata[baseKey]?.label ||
          multimediaCustomRoleMetadata[baseKey]?.label ||
          baseKey;

        if (Array.isArray(val)) {
          if (val.includes(uid)) {
            assignedRoles.push(`${label}${suffix}`);
          }
        } else if (val === uid) {
          assignedRoles.push(`${label}${suffix}`);
        }
      });
    }

    if (assignedRoles.length === 0) {
      if (schedule.ministry === "dance") {
        assignedRoles.push("Dança");
      } else if (schedule.ministry === "multimedia") {
        assignedRoles.push("Multimídia");
      } else {
        assignedRoles.push("Integrante");
      }
    }

    return assignedRoles;
  };

  const handleSetMemberAttendance = async (
    uid: string,
    newStatus: "confirmed" | "declined" | "pending"
  ) => {
    if (!viewSchedule || !user || !canLaunchScheduleAttendance) return;
    setUpdatingAttendanceUid(uid);
    try {
      const nowStr = new Date().toISOString();
      const roleTitle = isScaleWorshipMinister ? "Ministro de Louvor" : "Líder do Ministério";
      const actorName = userData?.name || user.displayName || roleTitle;
      const mObj = members.find((m) => m.uid === uid);
      const mName = mObj?.name || (uid === user.uid ? (userData?.name || user.displayName) : "Integrante");

      const currentConfirmations = { ...((viewSchedule as any).confirmations || {}) };
      let currentConfirmed = [...((viewSchedule as any).confirmedMembers || [])];
      let currentDeclined = [...((viewSchedule as any).declinedMembers || [])];

      let firestoreUpdate: Record<string, any> = {};
      if (newStatus === "confirmed") {
        const newConfData = {
          status: "confirmed",
          confirmedAt: nowStr,
          userName: mName,
          confirmedBy: actorName,
          confirmedByUid: user.uid,
          confirmedByRole: roleTitle,
          note: `Presença lançada por ${roleTitle} (${actorName})`,
        };
        currentConfirmations[uid] = newConfData;
        if (!currentConfirmed.includes(uid)) currentConfirmed.push(uid);
        currentDeclined = currentDeclined.filter((id) => id !== uid);
        firestoreUpdate = {
          [`confirmations.${uid}`]: newConfData,
          confirmedMembers: arrayUnion(uid),
          declinedMembers: arrayRemove(uid),
          updatedAt: serverTimestamp(),
        };
      } else if (newStatus === "declined") {
        const newConfData = {
          status: "declined",
          declinedAt: nowStr,
          userName: mName,
          confirmedBy: actorName,
          confirmedByUid: user.uid,
          confirmedByRole: roleTitle,
          reason: `Ausência informada por ${roleTitle} (${actorName})`,
        };
        currentConfirmations[uid] = newConfData;
        if (!currentDeclined.includes(uid)) currentDeclined.push(uid);
        currentConfirmed = currentConfirmed.filter((id) => id !== uid);
        firestoreUpdate = {
          [`confirmations.${uid}`]: newConfData,
          declinedMembers: arrayUnion(uid),
          confirmedMembers: arrayRemove(uid),
          updatedAt: serverTimestamp(),
        };
      } else {
        delete currentConfirmations[uid];
        currentConfirmed = currentConfirmed.filter((id) => id !== uid);
        currentDeclined = currentDeclined.filter((id) => id !== uid);
        firestoreUpdate = {
          [`confirmations.${uid}`]: deleteField(),
          confirmedMembers: arrayRemove(uid),
          declinedMembers: arrayRemove(uid),
          updatedAt: serverTimestamp(),
        };
      }

      await updateDoc(doc(db, "schedules", viewSchedule.id), firestoreUpdate);

      const updatePayload: Record<string, any> = {
        confirmedMembers: currentConfirmed,
        declinedMembers: currentDeclined,
        confirmations: currentConfirmations,
      };

      setSelectedScheduleForView((prev) => {
        if (!prev || prev.id !== viewSchedule.id) return prev;
        return {
          ...prev,
          ...updatePayload,
        } as any;
      });

      setSchedules((prev) =>
        prev.map((s) => (s.id === viewSchedule.id ? ({ ...s, ...updatePayload } as any) : s))
      );

      auditUpdate(
        "Schedule",
        viewSchedule.id,
        `Presença Individual (${mName} - ${newStatus === "confirmed" ? "Presente" : newStatus === "declined" ? "Ausente" : "Pendente"}) - ${viewSchedule.date}`,
        { status: (viewSchedule as any).confirmations?.[uid]?.status || "pending" },
        { status: newStatus, memberUid: uid, memberName: mName, updatedBy: actorName, role: roleTitle },
        { churchId: viewSchedule.churchId, departmentId: viewSchedule.ministry || null }
      ).catch((err) => console.warn("Audit attendance update notice:", err));

      setBulkPresenceFeedback({
        type: "success",
        message: `${mName}: presença ${newStatus === "confirmed" ? "confirmada" : newStatus === "declined" ? "marcada como ausente" : "redefinida para pendente"}.`,
      });
      setTimeout(() => setBulkPresenceFeedback(null), 3500);
    } catch (error) {
      console.error("Erro ao atualizar presença individual:", error);
      setBulkPresenceFeedback({
        type: "error",
        message: "Erro ao salvar alteração. Tente novamente.",
      });
      setTimeout(() => setBulkPresenceFeedback(null), 3500);
    } finally {
      setUpdatingAttendanceUid(null);
    }
  };

  const handleResetAllAttendance = async () => {
    if (!viewSchedule || !user || !canLaunchScheduleAttendance) return;
    setIsBulkConfirmingAttendance(true);
    try {
      const updatePayload: Record<string, any> = {
        confirmedMembers: [],
        declinedMembers: [],
        confirmations: {},
      };

      await updateDoc(doc(db, "schedules", viewSchedule.id), updatePayload);

      setSelectedScheduleForView((prev) => {
        if (!prev || prev.id !== viewSchedule.id) return prev;
        return {
          ...prev,
          ...updatePayload,
        } as any;
      });

      setSchedules((prev) =>
        prev.map((s) => (s.id === viewSchedule.id ? ({ ...s, ...updatePayload } as any) : s))
      );

      setBulkPresenceFeedback({
        type: "success",
        message: "Todas as presenças foram redefinidas para pendente.",
      });
      setTimeout(() => setBulkPresenceFeedback(null), 3500);
    } catch (error) {
      console.error("Erro ao redefinir presenças:", error);
    } finally {
      setIsBulkConfirmingAttendance(false);
    }
  };

  return (
    <div className="space-y-8 max-w-6xl">
      {/* Tab Selector */}
      <div className="flex border-b border-slate-200 dark:border-slate-800 gap-6">
        <button
          onClick={() => setActiveTab("worship")}
          className={`pb-4 px-2 font-display font-black text-lg transition-all relative ${
            activeTab === "worship"
              ? "text-blue-800 dark:text-blue-400 font-bold"
              : "text-slate-400 dark:text-slate-600 hover:text-slate-600"
          }`}
        >
          {activeTab === "worship" && (
            <span className="absolute bottom-0 left-0 w-full h-1 bg-blue-800 dark:bg-blue-400 rounded-full" />
          )}
          Ministério de Louvor
        </button>
        <button
          onClick={() => setActiveTab("multimedia")}
          className={`pb-4 px-2 font-display font-black text-lg transition-all relative ${
            activeTab === "multimedia"
              ? "text-purple-800 dark:text-purple-400 font-bold"
              : "text-slate-400 dark:text-slate-600 hover:text-slate-600"
          }`}
        >
          {activeTab === "multimedia" && (
            <span className="absolute bottom-0 left-0 w-full h-1 bg-purple-800 dark:bg-purple-400 rounded-full" />
          )}
          Ministério de Multimídia
        </button>
        <button
          onClick={() => setActiveTab("dance")}
          className={`pb-4 px-2 font-display font-black text-lg transition-all relative flex items-center gap-2 ${
            activeTab === "dance"
              ? "text-rose-600 dark:text-rose-400 font-bold"
              : "text-slate-400 dark:text-slate-600 hover:text-slate-600"
          }`}
        >
          {activeTab === "dance" && (
            <span className="absolute bottom-0 left-0 w-full h-1 bg-rose-600 dark:bg-rose-400 rounded-full" />
          )}
          <BallerinaIcon className="w-5 h-5 inline-block" />
          Ministério de Dança
        </button>
      </div>

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <h2 className="text-3xl font-display font-black text-slate-900 dark:text-slate-100 italic tracking-tight">
            {activeTab === "worship"
              ? "Escalas de Louvor"
              : activeTab === "multimedia"
              ? "Escalas de Multimídia"
              : "Escalas de Dança"}
          </h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mt-1">
            {activeTab === "worship"
              ? "Organize e visualize o cronograma do seu ministério de música."
              : activeTab === "multimedia"
              ? "Organize e visualize as escalas de som, projeção, fotografia e câmeras do seu ministério de multimídia."
              : "Organize e visualize as escalas de dança, coreografias, figurinos e ministrantes da sua igreja."}
          </p>
        </div>

        <div className="flex items-center gap-3 bg-slate-100 dark:bg-slate-800/50 p-1.5 rounded-[1.25rem] border border-slate-200 dark:border-slate-800 shadow-sm">
          <button
            onClick={() => setViewMode("week")}
            className={`px-6 py-2 rounded-xl text-xs font-bold transition-all ${
              viewMode === "week"
                ? "bg-white dark:bg-slate-700 text-blue-800 dark:text-blue-200 shadow-md transform scale-105"
                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            Semanal
          </button>
          <button
            onClick={() => setViewMode("month")}
            className={`px-6 py-2 rounded-xl text-xs font-bold transition-all ${
              viewMode === "month"
                ? "bg-white dark:bg-slate-700 text-blue-800 dark:text-blue-200 shadow-md transform scale-105"
                : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
            }`}
          >
            Mensal
          </button>
        </div>

        {activeTab === "worship" && canManageWorship && (
          <button
            onClick={() => {
              setEditingSchedule(null);
              setSelectedProfileId("padrao");
              setFormData({
                date: "",
                churchId: userData?.churchId || "",
                bandId: "master",
                serviceId: "",
                songs: [],
                roles: {
                  mainMinister: "",
                  drummer: "",
                  bassist: "",
                  keyboardist: "",
                  acousticGuitarist: "",
                  electricGuitarist: "",
                  baritone: "",
                  contralto: "",
                  soprano: "",
                  mezzoSoprano: "",
                  audioTech: "",
                  projectionOperator: "",
                  mediaCreator: "",
                  socialMediaManager: "",
                },
                notes: "",
                locationType: "internal",
                locationName: "",
              });
              setIsModalOpen(true);
            }}
            className="bg-blue-800 hover:bg-blue-900 text-white px-8 py-3.5 rounded-2xl font-bold flex items-center gap-2 transition-all shadow-xl shadow-blue-800/20 active:scale-95 ml-auto"
          >
            <Plus className="w-5 h-5" />
            Nova Escala de Louvor
          </button>
        )}

        {activeTab === "multimedia" && canManageMultimedia && (
          <button
            onClick={() => handleOpenMultimediaModal(null)}
            className="bg-purple-800 hover:bg-purple-900 text-white px-8 py-3.5 rounded-2xl font-bold flex items-center gap-2 transition-all shadow-xl shadow-purple-800/20 active:scale-95 ml-auto"
          >
            <Plus className="w-5 h-5" />
            Nova Escala de Multimídia
          </button>
        )}

        {activeTab === "dance" && canManageDance && (
          <div className="flex items-center gap-2 ml-auto flex-wrap">
            {userData?.churchId && (
              <Link
                href={`/dashboard/churches/${userData.churchId}/ministries/danca/scale-config`}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 px-5 py-3.5 rounded-2xl font-bold flex items-center gap-2 transition-all shadow-sm active:scale-95 text-xs cursor-pointer"
                title="Configurar vagas e funções da escala de dança"
              >
                <Sliders className="w-4 h-4 text-rose-500" />
                <span>Configurar Escala</span>
              </Link>
            )}
            <button
              onClick={() => handleOpenDanceModal(null)}
              className="bg-rose-600 hover:bg-rose-700 text-white px-8 py-3.5 rounded-2xl font-bold flex items-center gap-2 transition-all shadow-xl shadow-rose-600/20 active:scale-95 cursor-pointer text-xs"
            >
              <Plus className="w-5 h-5" />
              Nova Escala de Dança
            </button>
          </div>
        )}
      </div>

      {/* Navegador de Semanas / Períodos com Botões Anterior e Próxima */}
      <div className="bg-white dark:bg-slate-900 rounded-[2rem] border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-sm relative z-10">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
          {/* Botão Anterior */}
          <button
            type="button"
            id="btn-semana-anterior"
            onClick={() => {
              if (viewMode === "week") {
                setWeekOffset((prev) => prev - 1);
              } else {
                setMonthOffset((prev) => prev - 1);
              }
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Anterior</span>
          </button>

          {/* Indicador Central da Semana Atual / Selecionada */}
          <div className="flex flex-col items-center text-center gap-1.5">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "px-3 py-1 rounded-full text-[11px] font-black uppercase tracking-wider",
                  (viewMode === "week" ? weekOffset === 0 : monthOffset === 0)
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                    : "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50"
                )}
              >
                {viewMode === "week"
                  ? getWeekBadgeTitle(weekOffset)
                  : monthOffset === 0
                  ? "Mês Atual"
                  : monthOffset === -1
                  ? "Mês Passado"
                  : monthOffset === 1
                  ? "Próximo Mês"
                  : `${Math.abs(monthOffset)} meses ${monthOffset < 0 ? "atrás" : "à frente"}`}
              </span>

              {((viewMode === "week" && weekOffset !== 0) ||
                (viewMode === "month" && monthOffset !== 0)) && (
                <button
                  type="button"
                  onClick={() => {
                    setWeekOffset(0);
                    setMonthOffset(0);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300 underline cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Ir para semana atual
                </button>
              )}
            </div>

            <span className="text-base sm:text-lg font-black text-slate-800 dark:text-slate-100 tracking-tight">
              {viewMode === "week"
                ? formatWeekLabel(currentWeekRange.start, currentWeekRange.end)
                : currentMonthLabel}
            </span>

            <span className="text-xs text-slate-400 dark:text-slate-500 font-medium">
              {schedulesCountInPeriod === 0
                ? "Nenhuma escala agendada para este período"
                : `${schedulesCountInPeriod} ${
                    schedulesCountInPeriod === 1
                      ? "escala agendada para este período"
                      : "escalas agendadas para este período"
                  }`}
            </span>
          </div>

          {/* Botão Próxima */}
          <button
            type="button"
            id="btn-semana-proxima"
            onClick={() => {
              if (viewMode === "week") {
                setWeekOffset((prev) => prev + 1);
              } else {
                setMonthOffset((prev) => prev + 1);
              }
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer"
          >
            <span>Próxima</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="space-y-12">
        {loading ? (
          <div className="flex justify-center p-20">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-800"></div>
          </div>
        ) : viewMode === "month" ? (
          <div className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200/80 dark:border-slate-800 p-6 sm:p-10 shadow-sm space-y-8">
            {/* Cabeçalho do Calendário */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-xl sm:text-2xl font-black text-slate-800 dark:text-slate-100 flex items-center gap-3">
                  <CalendarIcon className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                  <span className="capitalize">{currentMonthLabel}</span>
                </h3>
                <p className="text-xs sm:text-sm text-slate-400 dark:text-slate-500 font-medium mt-1">
                  Clique no dia com escala para abrir as informações da escala.
                </p>
              </div>

              {/* Legenda das Cores */}
              <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
                <div className="flex items-center gap-2">
                  <span className="w-4 h-4 rounded-md bg-blue-50 border border-blue-200 dark:bg-blue-950/50 dark:border-blue-800 flex items-center justify-center text-[10px] text-blue-600 dark:text-blue-400 font-black">
                    ●
                  </span>
                  <span className="text-slate-700 dark:text-slate-300">Com escala</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="w-4 h-4 rounded-md bg-slate-100 border border-slate-200/80 dark:bg-slate-800 dark:border-slate-700"></span>
                  <span className="text-slate-400 dark:text-slate-500">Sem escala</span>
                </div>
              </div>
            </div>

            {/* Grid dos Dias da Semana e Dias do Mês */}
            <div className="grid grid-cols-7 gap-2 sm:gap-3 text-center">
              {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((dayName, idx) => (
                <div
                  key={dayName}
                  className={cn(
                    "py-2 text-[11px] sm:text-xs font-black uppercase tracking-wider",
                    idx === 0 || idx === 6
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-slate-400 dark:text-slate-500"
                  )}
                >
                  {dayName}
                </div>
              ))}

              {/* Células em branco dos dias que antecedem o dia 1 do mês */}
              {Array.from({ length: firstDayOfWeek }).map((_, idx) => (
                <div
                  key={`blank-prev-${idx}`}
                  className="aspect-square w-full rounded-2xl bg-slate-50/30 dark:bg-slate-900/20 border border-dashed border-slate-100 dark:border-slate-800/40 flex items-center justify-center opacity-25 select-none"
                />
              ))}

              {/* Dias do Mês (apenas números dos dias) */}
              {Array.from({ length: totalDaysInMonth }).map((_, idx) => {
                const dayNumber = idx + 1;
                const dateString = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}-${String(dayNumber).padStart(2, "0")}`;
                const daySchedules = schedules.filter(
                  (s) => s.date.split("T")[0] === dateString
                );
                const hasSchedule = daySchedules.length > 0;
                const dayHasConflict = daySchedules.some(
                  (s) => scheduleConflictsMap.get(s.id)?.hasConflict
                );
                const isToday =
                  new Date().toISOString().split("T")[0] === dateString;

                return (
                  <button
                    key={`day-${dayNumber}`}
                    type="button"
                    id={`btn-calendario-dia-${dayNumber}`}
                    onClick={() => handleDayClick(dayNumber)}
                    className={cn(
                      "aspect-square w-full rounded-2xl flex flex-col items-center justify-center transition-all cursor-pointer relative group active:scale-95 shadow-xs",
                      hasSchedule
                        ? "bg-blue-50 text-blue-600 border border-blue-200/90 hover:bg-blue-100 hover:border-blue-300 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800 dark:hover:bg-blue-900/50 hover:shadow-md font-bold"
                        : "bg-slate-50 text-slate-400 border border-slate-100 dark:bg-slate-800/40 dark:text-slate-500 dark:border-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-600 dark:hover:text-slate-400 font-medium",
                      isToday && "ring-2 ring-blue-500/50 ring-offset-2 dark:ring-offset-slate-900"
                    )}
                    title={
                      dayHasConflict
                        ? `${dayNumber} de ${currentMonthLabel} - ⚠️ Conflito de integrantes escalados em ministérios diferentes neste dia!`
                        : hasSchedule
                        ? `${dayNumber} de ${currentMonthLabel} - ${daySchedules.length} ${daySchedules.length === 1 ? "escala" : "escalas"}`
                        : `${dayNumber} de ${currentMonthLabel} - Nenhuma escala`
                    }
                  >
                    {/* Indicador de Alerta de Conflito de Ministérios no Dia */}
                    {dayHasConflict && (
                      <span
                        className="absolute top-1.5 right-1.5 p-1 rounded-full bg-amber-500 text-white shadow-xs animate-bounce"
                        title="Atenção: Integrante escalado em dois ministérios diferentes neste dia e período!"
                      >
                        <AlertTriangle className="w-2.5 h-2.5 text-white" />
                      </span>
                    )}

                    {/* Apenas o número do dia */}
                    <span className="text-base sm:text-2xl font-black tracking-tight">
                      {dayNumber}
                    </span>

                    {/* Badge indicador de quantidade se houver múltiplas escalas */}
                    {hasSchedule && daySchedules.length > 1 && (
                      <span className="absolute bottom-1 sm:bottom-1.5 px-1.5 py-0.2 rounded-full text-[9px] font-black bg-blue-200/70 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300">
                        {daySchedules.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : groupedData.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2.5rem] p-12 text-center space-y-4 shadow-xs">
            <div className="w-16 h-16 mx-auto rounded-3xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
              <CalendarIcon className="w-8 h-8 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="space-y-1">
              <h4 className="text-xl font-bold text-slate-800 dark:text-slate-100">
                Nenhuma escala encontrada
              </h4>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Não há escalas agendadas para a semana selecionada ({formatWeekLabel(currentWeekRange.start, currentWeekRange.end)}).
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {weekOffset !== 0 && viewMode === "week" && (
                <button
                  type="button"
                  onClick={() => setWeekOffset(0)}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  Voltar para Semana Atual
                </button>
              )}
            </div>
          </div>
        ) : (
          groupedData.map(([groupTitle, items]) => (
            <div key={groupTitle} className="space-y-6">
              <div className="flex items-center gap-4 px-2">
                <h3 className="text-sm font-black text-slate-400 dark:text-slate-600 uppercase tracking-[0.2em] whitespace-nowrap">
                  {viewMode === "week" ? `Semana: ${groupTitle}` : groupTitle}
                </h3>
                <div className="h-[1px] w-full bg-slate-100 dark:bg-slate-800" />
              </div>

              <div className="grid grid-cols-1 gap-6">
                {items.map((schedule) => {
                  const serviceName = schedule.serviceId
                    ? services.find((s) => s.id === schedule.serviceId)?.name
                    : null;
                  const safeDate = schedule.date.includes("T")
                    ? schedule.date
                    : `${schedule.date}T12:00:00`;

                  if (activeTab === "multimedia") {
                    return (
                      <div
                        key={schedule.id}
                        onClick={() => setSelectedScheduleForView(schedule)}
                        className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-xl hover:border-purple-300 dark:hover:border-purple-900/50 transition-all flex flex-col md:flex-row md:items-center gap-8 relative group cursor-pointer active:scale-[0.99]"
                      >
                        <div className="flex-shrink-0 flex items-center gap-6">
                          <div className="w-20 h-20 bg-purple-50 dark:bg-purple-900/20 rounded-[2rem] flex flex-col items-center justify-center text-purple-800 dark:text-purple-400 border border-purple-100 dark:border-purple-900/30 shadow-inner">
                            <span className="text-[10px] uppercase font-black tracking-widest">
                              {new Date(safeDate)
                                .toLocaleDateString("pt-BR", { month: "short" })
                                .replace(".", "")}
                            </span>
                            <span className="text-3xl font-black">
                              {new Date(safeDate).getDate()}
                            </span>
                          </div>
                          <div>
                            <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 italic">
                              {churches.find((c) => c.id === schedule.churchId)
                                ?.name || "Igreja"}
                            </h3>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5">
                              <span className="px-2.5 py-0.5 bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-purple-200 dark:border-purple-800/50">
                                Multimídia
                              </span>
                              {/* INDICADOR DE ALERTA DE CONFLITO ENTRE MINISTÉRIOS */}
                              <ScheduleConflictBadge summary={scheduleConflictsMap.get(schedule.id)} />
                              {schedule.locationType === "external" ? (
                                <span className="px-2.5 py-0.5 bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-rose-200 dark:border-rose-800/50 flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-rose-500" />{" "}
                                  Externo:{" "}
                                  {schedule.locationName || "Local Externo"}
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-emerald-500" />{" "}
                                  Interno (Igreja)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-4 text-slate-400 dark:text-slate-500 text-xs font-medium mt-2">
                              {serviceName && (
                                <span className="flex items-center gap-1.5 px-2 py-0.5 bg-slate-50 dark:bg-slate-800 rounded-md">
                                  <Clock className="w-3.5 h-3.5" /> {serviceName}
                                </span>
                              )}
                              <span className="flex items-center gap-1.5">
                                <CalendarIcon className="w-3.5 h-3.5" />{" "}
                                {new Date(safeDate).toLocaleDateString("pt-BR", {
                                  weekday: "long",
                                })}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Mid Section - Roles assigned */}
                        <div className="flex-1 border-y md:border-y-0 md:border-x border-slate-100 dark:border-slate-800 py-6 md:py-0 md:px-10 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                          {[
                            { title: "Projeção (PC)", key: "pcOperators", icon: Monitor, color: "text-blue-500 bg-blue-50/50 dark:bg-blue-900/10 dark:text-blue-400 border-blue-100 dark:border-blue-900/30" },
                            { title: "Redes Sociais", key: "socialMediaOperators", icon: Share2, color: "text-green-500 bg-green-50/50 dark:bg-green-900/10 dark:text-green-400 border-green-100 dark:border-green-900/30" },
                            { title: "Fotografia", key: "photographyOperators", icon: Camera, color: "text-amber-500 bg-amber-50/50 dark:bg-amber-900/10 dark:text-amber-400 border-amber-100 dark:border-amber-900/30" },
                            { title: "Câmera", key: "cameraOperators", icon: Video, color: "text-indigo-500 bg-indigo-50/50 dark:bg-indigo-900/10 dark:text-indigo-400 border-indigo-100 dark:border-indigo-900/30" },
                          ].map((role) => {
                            const uids = (schedule.roles as any)?.[role.key] || [];
                            const IconComp = role.icon;
                            return (
                              <div key={role.title} className="space-y-1">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                  {role.title}
                                </span>
                                <div className="space-y-1">
                                  {uids.filter(Boolean).length === 0 ? (
                                    <span className="text-[10px] text-slate-400 italic">Vago</span>
                                  ) : (
                                    uids.filter(Boolean).map((uid: string, uIdx: number) => {
                                      const uName = members.find((m) => m.uid === uid)?.name || "Membro";
                                      const hasMemberConflict = scheduleConflictsMap.get(schedule.id)?.conflictingMemberIds?.has(uid);
                                      return (
                                        <div
                                          key={`${uid}-${uIdx}`}
                                          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border ${role.color} ${
                                            hasMemberConflict ? "ring-2 ring-amber-500/70 border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30" : ""
                                          }`}
                                          title={hasMemberConflict ? `Atenção: ${uName} está escalado(a) em outro ministério neste mesmo dia/período!` : undefined}
                                        >
                                          <IconComp className="w-3 h-3" />
                                          <span className="truncate">{uName.split(" ")[0]}</span>
                                          {hasMemberConflict && (
                                            <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0 animate-pulse" />
                                          )}
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <div className="flex-shrink-0 flex items-center gap-4">
                          {canManageMultimedia && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenMultimediaModal(schedule);
                              }}
                              className="p-4 text-slate-300 hover:text-purple-800 hover:bg-purple-50 dark:hover:bg-purple-900/20 transition-all bg-slate-50 dark:bg-slate-800/50 rounded-2xl"
                            >
                              <Edit2 className="w-5 h-5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  if (activeTab === "dance") {
                    const danceLeaderUids = (((schedule.roles as any)?.danceLeader || []) as string[]).filter(Boolean);
                    const dancerUids = (((schedule.roles as any)?.dancers || []) as string[]).filter(Boolean);
                    const choreographerUids = (((schedule.roles as any)?.choreographer || []) as string[]).filter(Boolean);
                    const costumeUids = (((schedule.roles as any)?.costume || []) as string[]).filter(Boolean);
                    const choreography = (schedule as any).choreography;
                    const costume = (schedule as any).costume;

                    return (
                      <div
                        key={schedule.id}
                        onClick={() => setSelectedScheduleForView(schedule)}
                        className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-xl hover:border-rose-300 dark:hover:border-rose-900/50 transition-all flex flex-col md:flex-row md:items-center gap-8 relative group cursor-pointer active:scale-[0.99]"
                      >
                        <div className="flex-shrink-0 flex items-center gap-6">
                          <div className="w-20 h-20 bg-rose-50 dark:bg-rose-900/20 rounded-[2rem] flex flex-col items-center justify-center text-rose-800 dark:text-rose-400 border border-rose-100 dark:border-rose-900/30 shadow-inner">
                            <span className="text-[10px] uppercase font-black tracking-widest">
                              {new Date(safeDate)
                                .toLocaleDateString("pt-BR", { month: "short" })
                                .replace(".", "")}
                            </span>
                            <span className="text-3xl font-black">
                              {new Date(safeDate).getDate()}
                            </span>
                          </div>
                          <div>
                            <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 italic">
                              {churches.find((c) => c.id === schedule.churchId)?.name || "Igreja"}
                            </h3>
                            <div className="flex flex-wrap items-center gap-2 mt-1.5">
                              <span className="px-2.5 py-0.5 bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-rose-200 dark:border-rose-800/50 flex items-center gap-1">
                                <BallerinaIcon className="w-3 h-3 text-rose-500" />
                                Dança
                              </span>
                              {/* INDICADOR DE ALERTA DE CONFLITO ENTRE MINISTÉRIOS */}
                              <ScheduleConflictBadge summary={scheduleConflictsMap.get(schedule.id)} />
                              {schedule.locationType === "external" ? (
                                <span className="px-2.5 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-amber-200 dark:border-amber-800/50 flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-amber-500" />{" "}
                                  Externo:{" "}
                                  {schedule.locationName || "Local Externo"}
                                </span>
                              ) : (
                                <span className="px-2.5 py-0.5 bg-emerald-100 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-1">
                                  <MapPin className="w-3 h-3 text-emerald-500" />{" "}
                                  Interno (Igreja)
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-4 text-slate-400 dark:text-slate-500 text-xs font-medium mt-2">
                              {serviceName && (
                                <span className="flex items-center gap-1.5 px-2 py-0.5 bg-slate-50 dark:bg-slate-800 rounded-md">
                                  <Clock className="w-3.5 h-3.5" /> {serviceName}
                                </span>
                              )}
                              <span className="flex items-center gap-1.5">
                                <CalendarIcon className="w-3.5 h-3.5" />{" "}
                                {new Date(safeDate).toLocaleDateString("pt-BR", {
                                  weekday: "long",
                                })}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Mid Section - Dance Roles assigned */}
                        <div className="flex-1 border-y md:border-y-0 md:border-x border-slate-100 dark:border-slate-800 py-6 md:py-0 md:px-10 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                          {/* Líder */}
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                              Líder / Ministrante
                            </span>
                            <div>
                              {danceLeaderUids.length === 0 ? (
                                <span className="text-[10px] text-slate-400 italic">Vago</span>
                              ) : (
                                danceLeaderUids.map((uid, lIdx) => {
                                  const name = members.find((m) => m.uid === uid)?.name || "Membro";
                                  const hasMemberConflict = scheduleConflictsMap.get(schedule.id)?.conflictingMemberIds?.has(uid);
                                  return (
                                    <div
                                      key={`dance-leader-${uid}-${lIdx}`}
                                      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold border text-rose-600 bg-rose-50/50 dark:bg-rose-900/10 dark:text-rose-400 border-rose-100 dark:border-rose-900/30 ${
                                        hasMemberConflict ? "ring-2 ring-amber-500/70 border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30" : ""
                                      }`}
                                      title={hasMemberConflict ? `Atenção: ${name} está escalado(a) em outro ministério neste mesmo dia/período!` : undefined}
                                    >
                                      <BallerinaIcon className="w-3 h-3 text-rose-500" />
                                      <span className="truncate">{name.split(" ")[0]}</span>
                                      {hasMemberConflict && (
                                        <AlertTriangle className="w-3 h-3 text-amber-500 shrink-0 animate-pulse" />
                                      )}
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>

                          {/* Dançarinos */}
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                              Dançarinos(as) ({dancerUids.length})
                            </span>
                            <div className="flex flex-wrap gap-1">
                              {dancerUids.length === 0 ? (
                                <span className="text-[10px] text-slate-400 italic">Nenhum</span>
                              ) : (
                                dancerUids.slice(0, 3).map((uid, dIdx) => {
                                  const name = members.find((m) => m.uid === uid)?.name || "Membro";
                                  const hasMemberConflict = scheduleConflictsMap.get(schedule.id)?.conflictingMemberIds?.has(uid);
                                  return (
                                    <span
                                      key={`dancer-${uid}-${dIdx}`}
                                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-300 border border-pink-100 dark:border-pink-900/40 inline-flex items-center gap-1 ${
                                        hasMemberConflict ? "ring-2 ring-amber-500/70 border-amber-300 text-amber-800 bg-amber-50" : ""
                                      }`}
                                      title={hasMemberConflict ? `Atenção: ${name} está escalado(a) em outro ministério neste mesmo dia/período!` : undefined}
                                    >
                                      <span>{name.split(" ")[0]}</span>
                                      {hasMemberConflict && (
                                        <AlertTriangle className="w-2.5 h-2.5 text-amber-500 shrink-0 animate-pulse" />
                                      )}
                                    </span>
                                  );
                                })
                              )}
                              {dancerUids.length > 3 && (
                                <span className="text-[10px] font-bold text-slate-400 self-center">
                                  +{dancerUids.length - 3}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Coreografia */}
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                              Coreografia
                            </span>
                            <div>
                              {choreography ? (
                                <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold border text-purple-600 bg-purple-50/50 dark:bg-purple-900/10 dark:text-purple-400 border-purple-100 dark:border-purple-900/30 truncate">
                                  <Sparkles className="w-3 h-3 flex-shrink-0" />
                                  <span className="truncate">{choreography}</span>
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-400 italic">Não definida</span>
                              )}
                            </div>
                          </div>

                          {/* Figurino */}
                          <div className="space-y-1">
                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                              Figurino
                            </span>
                            <div>
                              {costume ? (
                                <div className="flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold border text-amber-600 bg-amber-50/50 dark:bg-amber-900/10 dark:text-amber-400 border-amber-100 dark:border-amber-900/30 truncate">
                                  <Tag className="w-3 h-3 flex-shrink-0" />
                                  <span className="truncate">{costume}</span>
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-400 italic">Não definido</span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex-shrink-0 flex items-center gap-4">
                          {canManageDance && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenDanceModal(schedule);
                              }}
                              className="p-4 text-slate-300 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-all bg-slate-50 dark:bg-slate-800/50 rounded-2xl cursor-pointer"
                            >
                              <Edit2 className="w-5 h-5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={schedule.id}
                      onClick={() => setSelectedScheduleForView(schedule)}
                      className="bg-white dark:bg-slate-900 p-8 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-xl hover:border-blue-300 dark:hover:border-blue-900/50 transition-all flex flex-col md:flex-row md:items-center gap-8 relative group cursor-pointer active:scale-[0.99]"
                    >
                      <div className="flex-shrink-0 flex items-center gap-6">
                        <div className="w-20 h-20 bg-blue-50 dark:bg-blue-900/20 rounded-[2rem] flex flex-col items-center justify-center text-blue-800 dark:text-blue-400 border border-blue-100 dark:border-blue-900/30 shadow-inner">
                          <span className="text-[10px] uppercase font-black tracking-widest">
                            {new Date(safeDate)
                              .toLocaleDateString("pt-BR", { month: "short" })
                              .replace(".", "")}
                          </span>
                          <span className="text-3xl font-black">
                            {new Date(safeDate).getDate()}
                          </span>
                        </div>
                        <div>
                          <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 italic">
                            {churches.find((c) => c.id === schedule.churchId)
                              ?.name || "Igreja"}
                          </h3>
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            <span className="px-2.5 py-0.5 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-amber-200 dark:border-amber-800/50">
                              {schedule.bandId === "master" || !schedule.bandId
                                ? "Ministério Principal"
                                : bands.find((b) => b.id === schedule.bandId)
                                    ?.name || "Banda Extra"}
                            </span>
                            {/* INDICADOR DE ALERTA DE CONFLITO ENTRE MINISTÉRIOS */}
                            <ScheduleConflictBadge summary={scheduleConflictsMap.get(schedule.id)} />
                            {schedule.locationType === "external" ? (
                              <span className="px-2.5 py-0.5 bg-rose-100 dark:bg-rose-900/30 text-rose-700 dark:text-rose-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-rose-200 dark:border-rose-800/50 flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-rose-500" />{" "}
                                Externo:{" "}
                                {schedule.locationName || "Local Externo"}
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 rounded-md text-[10px] font-black uppercase tracking-wider border border-emerald-200 dark:border-emerald-800/50 flex items-center gap-1">
                                <MapPin className="w-3 h-3 text-emerald-500" />{" "}
                                Interno (Igreja)
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-slate-400 dark:text-slate-500 text-xs font-medium mt-2">
                            {serviceName && (
                              <span className="flex items-center gap-1.5 px-2 py-0.5 bg-slate-50 dark:bg-slate-800 rounded-md">
                                <Clock className="w-3.5 h-3.5" /> {serviceName}
                              </span>
                            )}
                            <span className="flex items-center gap-1.5">
                              <CalendarIcon className="w-3.5 h-3.5" />{" "}
                              {new Date(safeDate).toLocaleDateString("pt-BR", {
                                weekday: "long",
                              })}
                            </span>
                            {schedule.rehearsalDate && (
                              <span className="flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-400 border border-indigo-100/30 dark:border-indigo-900/40">
                                🗓️ Ensaio: {new Date(`${schedule.rehearsalDate}T12:00:00`).toLocaleDateString("pt-BR", {day: "numeric", month: "short"})} às {schedule.rehearsalTime}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex-1 border-y md:border-y-0 md:border-x border-slate-100 dark:border-slate-800 py-6 md:py-0 md:px-10 flex flex-col md:flex-row gap-8">
                        <div className="flex-1 space-y-3">
                          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-600">
                            <Music className="w-3 h-3" /> Playlist
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {schedule.playlist && schedule.playlist.length > 0 ? (
                              schedule.playlist.map((songId, sIdx) => {
                                const songObj = songs.find((s) => s.id === songId) || personalSongs.find((s) => s.id === songId);
                                return (
                                  <span
                                    key={`${songId}-${sIdx}`}
                                    className="px-3 py-1.5 bg-indigo-50/50 dark:bg-indigo-950/20 text-indigo-750 dark:text-indigo-350 rounded-xl text-xs font-bold border border-indigo-100/30 dark:border-indigo-900/30"
                                  >
                                    {songObj?.title || "..."}
                                  </span>
                                );
                              })
                            ) : (
                              <span className="text-xs text-slate-400 italic">
                                Nenhuma música na playlist
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex-1 space-y-3">
                          <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-600">
                            <Users className="w-3 h-3" /> Time Escalado
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {Array.from(new Set(schedule.members || []))
                              .filter((mid) => {
                                if (!schedule.roles) return true;
                                const worshipUids = new Set<string>();
                                Object.entries(schedule.roles).forEach(([key, val]) => {
                                  if (isWorshipRole(key) && typeof val === "string" && val.trim()) {
                                    worshipUids.add(val);
                                  }
                                });
                                return worshipUids.has(mid);
                              })
                              .map((mid) => {
                                const hasMemberConflict = scheduleConflictsMap.get(schedule.id)?.conflictingMemberIds?.has(mid);
                                const mObj = members.find((m) => m.uid === mid);
                                const mName = mObj?.name.split(" ")[0] || "...";
                                return (
                                  <div
                                    key={mid}
                                    className={`flex items-center gap-2 px-3 py-1.5 bg-blue-50/50 dark:bg-blue-900/10 text-blue-800 dark:text-blue-400 rounded-xl text-xs font-bold border border-blue-100 dark:border-blue-900/30 ${
                                      hasMemberConflict
                                        ? "ring-2 ring-amber-500/70 border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300"
                                        : ""
                                    }`}
                                    title={hasMemberConflict ? `Atenção: ${mObj?.name || "Integrante"} está escalado(a) em outro ministério neste mesmo dia/período!` : undefined}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${hasMemberConflict ? "bg-amber-500" : "bg-blue-500"}`}></span>
                                    <span>{mName}</span>
                                    <WorshipRoleBadges member={mObj} scheduleRoles={schedule.roles} memberUid={mid} size="xs" />
                                    {hasMemberConflict && (
                                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 animate-pulse" />
                                    )}
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      </div>

                      <div className="flex-shrink-0 flex items-center gap-4">
                        {canManageWorship && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingSchedule(schedule);
                              setSelectedProfileId(schedule.profileId || "padrao");
                              setFormData({
                                date: schedule.date.split("T")[0],
                                churchId: schedule.churchId,
                                bandId: schedule.bandId || "master",
                                serviceId: schedule.serviceId || "",
                                songs: schedule.songs,
                                roles: {
                                  mainMinister:
                                    schedule.roles?.mainMinister || "",
                                  drummer: schedule.roles?.drummer || "",
                                  bassist: schedule.roles?.bassist || "",
                                  keyboardist:
                                    schedule.roles?.keyboardist || "",
                                  acousticGuitarist:
                                    schedule.roles?.acousticGuitarist || "",
                                  electricGuitarist:
                                    schedule.roles?.electricGuitarist || "",
                                  baritone: schedule.roles?.baritone || "",
                                  contralto: schedule.roles?.contralto || "",
                                  soprano: schedule.roles?.soprano || "",
                                  mezzoSoprano:
                                    schedule.roles?.mezzoSoprano || "",
                                  audioTech: schedule.roles?.audioTech || "",
                                  projectionOperator:
                                    schedule.roles?.projectionOperator || "",
                                  mediaCreator:
                                    schedule.roles?.mediaCreator || "",
                                  socialMediaManager:
                                    schedule.roles?.socialMediaManager || "",
                                  ...(schedule.roles || {}),
                                } as Record<string, any>,
                                notes: schedule.notes || "",
                                locationType:
                                  schedule.locationType || "internal",
                                locationName: schedule.locationName || "",
                              });
                              setIsModalOpen(true);
                            }}
                            className="p-4 text-slate-300 hover:text-blue-800 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-all bg-slate-50 dark:bg-slate-800/50 rounded-2xl"
                          >
                            <Edit2 className="w-5 h-5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Detailed Schedule Viewer Popup */}
      {viewSchedule && (
        <div className="fixed inset-0 z-[100] flex items-start sm:items-center justify-center p-2 sm:p-4 md:p-6 overflow-y-auto transition-all">
          {/* Backdrop */}
          <div
            onClick={() => setSelectedScheduleForView(null)}
            className="fixed inset-0 bg-slate-950/40 dark:bg-slate-950/80 backdrop-blur-sm transition-opacity"
          />
          
          {/* Modal Body */}
          <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-3xl sm:rounded-[2.5rem] border border-slate-100 dark:border-slate-800 shadow-2xl p-4 sm:p-8 md:p-12 overflow-y-auto max-h-[94vh] sm:max-h-[92vh] flex flex-col my-auto animate-[fadeIn_0.2s_ease-out] custom-scrollbar">
            
            {/* Header Sticky */}
            <div className="sticky -top-4 sm:-top-8 md:-top-12 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md -mx-4 -mt-4 px-4 pt-4 sm:-mx-8 sm:-mt-8 sm:px-8 sm:pt-8 md:-mx-12 md:-mt-12 md:px-12 md:pt-12 pb-4 sm:pb-6 mb-4 sm:mb-6 border-b border-slate-100 dark:border-slate-800 flex justify-between items-start gap-4 sm:gap-6 shrink-0 shadow-2xs">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {isDanceScale ? (
                    <span className="px-3 py-1 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 rounded-full text-[10px] font-black uppercase tracking-wider border border-rose-100 dark:border-rose-900/40 flex items-center gap-1.5">
                      <BallerinaIcon className="w-3.5 h-3.5 text-rose-500" />
                      Ministério de Dança
                    </span>
                  ) : isWorshipScale ? (
                    <span className="px-3 py-1 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 rounded-full text-[10px] font-black uppercase tracking-wider border border-blue-100 dark:border-blue-900/40">
                      Ministério de Louvor
                    </span>
                  ) : (
                    <span className="px-3 py-1 bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300 rounded-full text-[10px] font-black uppercase tracking-wider border border-purple-100 dark:border-purple-900/40">
                      Ministério de Multimídia
                    </span>
                  )}
                  {viewSchedule.bandId && viewSchedule.bandId !== "master" && (
                    <span className="px-3 py-1 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-400 rounded-full text-[10px] font-black uppercase tracking-wider border border-amber-100 dark:border-amber-900/40">
                      {bands.find((b) => b.id === viewSchedule.bandId)?.name || "Banda Extra"}
                    </span>
                  )}
                  {/* Badge de Alerta de Conflito de Ministérios */}
                  <ScheduleConflictBadge summary={scheduleConflictsMap.get(viewSchedule.id)} />
                </div>
                <h3 className="text-2xl sm:text-3xl font-display font-black text-slate-900 dark:text-slate-100 tracking-tight leading-none italic">
                  {viewChurchName}
                </h3>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-400 dark:text-slate-500 text-xs font-semibold mt-3">
                  <span className="flex items-center gap-1.5">
                    <CalendarIcon className="w-4 h-4 text-slate-400" />
                    {new Date(viewSafeDate).toLocaleDateString("pt-BR", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </span>
                  {viewServiceName && (
                    <span className="flex items-center gap-1.5 px-2 py-0.5 bg-slate-50 dark:bg-slate-800 rounded-md">
                      <Clock className="w-3.5 h-3.5" /> {viewServiceName}
                    </span>
                  )}
                  <span className="flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-slate-400" />
                    {viewSchedule.locationType === "external"
                      ? `Externo: ${viewSchedule.locationName || "Local"}`
                      : "Interno (Templo)"}
                  </span>
                </div>
              </div>

              <button
                onClick={() => setSelectedScheduleForView(null)}
                className="p-3 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all rounded-full"
                aria-label="Fechar"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {/* Banner de Alerta se este Culto tiver Integrante Escalado em 2 Ministérios */}
            {scheduleConflictsMap.get(viewSchedule.id)?.hasConflict && (
              <div className="mb-6 p-4 rounded-2xl bg-amber-500/10 dark:bg-amber-950/40 border border-amber-500/30 flex items-start gap-3.5 shadow-2xs">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    Atenção: Conflito de Integrante entre Ministérios
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {scheduleConflictsMap.get(viewSchedule.id)?.tooltipText}
                  </p>
                </div>
              </div>
            )}

            {/* Controle de Presença da Escala & Lançamento por Líder/Ministro */}
            {(() => {
              if (!user) return null;
              const isUserInSchedule = Boolean(
                viewSchedule.members?.includes(user.uid) ||
                  (viewSchedule.roles && Object.values(viewSchedule.roles).some((v: any) => v === user.uid || (Array.isArray(v) && v.includes(user.uid))))
              );

              // Exibe se o usuário for o Líder do Ministério ou Ministro de Louvor, ou se for integrante da escala acompanhando
              if (!isUserInSchedule && !canLaunchScheduleAttendance) return null;

              const totalMembersCount = viewScheduleMemberUids.length;
              const confirmedCount = viewScheduleMemberUids.filter((uid) => isMemberConfirmed(viewSchedule, uid)).length;
              const declinedCount = viewScheduleMemberUids.filter((uid) => isMemberDeclined(viewSchedule, uid)).length;
              const allConfirmed = totalMembersCount > 0 && confirmedCount === totalMembersCount;

              return (
                <div className={`mb-6 p-4 sm:p-5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm transition-all ${
                  allConfirmed
                    ? "bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800"
                    : declinedCount > 0
                    ? "bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800"
                    : "bg-blue-50/90 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800 ring-2 ring-blue-500/10"
                }`}>
                  <div className="flex items-center gap-3">
                    <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0 shadow-xs ${
                      allConfirmed
                        ? "bg-emerald-600"
                        : declinedCount > 0
                        ? "bg-amber-600"
                        : "bg-blue-600"
                    }`}>
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">
                          Controle de Presença da Escala
                        </h4>

                        {/* Indicador Geral de Presenças */}
                        {totalMembersCount > 0 && (
                          <span className={`text-[10px] font-black px-2.5 py-0.5 rounded-full ${
                            allConfirmed
                              ? "bg-emerald-200 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
                              : "bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200"
                          }`}>
                            {allConfirmed
                              ? `Todos presentes (${confirmedCount}/${totalMembersCount})`
                              : `${confirmedCount} de ${totalMembersCount} presentes`}
                          </span>
                        )}
                        {declinedCount > 0 && (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300">
                            {declinedCount} {declinedCount === 1 ? "ausência" : "ausências"}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {canLaunchScheduleAttendance
                          ? `Como ${isScaleWorshipMinister ? "Ministro de Louvor desta escala" : "Líder do Ministério"}, você tem permissão para lançar a presença dos integrantes individualmente.`
                          : "Acompanhamento da confirmação de presença da equipe escalada."}
                      </p>

                      {/* Notificação de Feedback ao Lançar */}
                      {bulkPresenceFeedback && (
                        <div className={`mt-2 p-2 rounded-xl text-xs font-bold flex items-center gap-1.5 ${
                          bulkPresenceFeedback.type === "success"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                            : "bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300"
                        }`}>
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{bulkPresenceFeedback.message}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {/* BOTÃO EXCLUSIVO PARA O LÍDER DO MINISTÉRIO E PARA O MINISTRO DE LOUVOR DA RESPECTIVA ESCALA */}
                    {canLaunchScheduleAttendance && totalMembersCount > 0 && (
                      <button
                        id="btn-lancar-presenca-todos-integrantes"
                        type="button"
                        onClick={() => setIsAttendanceModalOpen(true)}
                        className={cn(
                          "px-4 py-2.5 rounded-xl text-xs font-black transition-all flex items-center gap-2 shadow-md active:scale-95 cursor-pointer",
                          allConfirmed
                            ? "bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20"
                            : "bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-800 hover:from-blue-800 hover:to-indigo-800 text-white shadow-blue-700/25"
                        )}
                        title="Abrir janela para lançar presença de todos os integrantes individualmente"
                      >
                        {allConfirmed ? (
                          <Check className="w-4 h-4 text-emerald-200" />
                        ) : (
                          <Users className="w-4 h-4 text-blue-200" />
                        )}
                        <span>
                          {allConfirmed
                            ? `Presenças Lançadas (${confirmedCount}/${totalMembersCount}) ✓`
                            : `Lançar Presença de Todos (${confirmedCount}/${totalMembersCount})`}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Conteúdo Principal da Escala (Rola com a pop-up inteira) */}
            <div className="flex-1 space-y-6 sm:space-y-8">
              
              {/* Observações / Notas */}
              {viewSchedule.notes && viewSchedule.notes.trim() && (
                <div className="p-5 bg-amber-50/70 dark:bg-amber-950/10 border border-amber-100 dark:border-amber-900/30 rounded-3xl space-y-2">
                  <h4 className="text-xs font-black uppercase tracking-widest text-amber-800 dark:text-amber-500 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" /> Observações (Louvor)
                  </h4>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {viewSchedule.notes}
                  </p>
                </div>
              )}

              {viewSchedule.multimediaNotes && viewSchedule.multimediaNotes.trim() && (
                <div className="p-5 bg-purple-50/70 dark:bg-purple-950/10 border border-purple-100 dark:border-purple-900/30 rounded-3xl space-y-2">
                  <h4 className="text-xs font-black uppercase tracking-widest text-purple-800 dark:text-purple-500 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-purple-500" /> Observações (Multimídia)
                  </h4>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {viewSchedule.multimediaNotes}
                  </p>
                </div>
              )}

              {/* Observações da Dança */}
              {(viewSchedule as any).danceNotes && (viewSchedule as any).danceNotes.trim() && (
                <div className="p-5 bg-rose-50/70 dark:bg-rose-950/10 border border-rose-100 dark:border-rose-900/30 rounded-3xl space-y-2">
                  <h4 className="text-xs font-black uppercase tracking-widest text-rose-800 dark:text-rose-400 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-500" /> Observações (Ministério de Dança)
                  </h4>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {(viewSchedule as any).danceNotes}
                  </p>
                </div>
              )}

              {/* Coreografia & Figurino de Dança */}
              {((viewSchedule as any).choreography || (viewSchedule as any).costume) && (
                <div className="p-5 bg-rose-50/50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 rounded-3xl space-y-3">
                  <h4 className="text-xs font-black uppercase tracking-widest text-rose-800 dark:text-rose-400 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-rose-500" /> Detalhes da Apresentação de Dança
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {(viewSchedule as any).choreography && (
                      <div className="p-3 bg-white dark:bg-slate-900 rounded-2xl border border-rose-100 dark:border-rose-900/30">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Coreografia / Música</span>
                        <p className="text-sm font-bold text-slate-800 dark:text-slate-100 mt-0.5">
                          {(viewSchedule as any).choreography}
                        </p>
                      </div>
                    )}
                    {(viewSchedule as any).costume && (
                      <div className="p-3 bg-white dark:bg-slate-900 rounded-2xl border border-rose-100 dark:border-rose-900/30">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Figurino / Vestimenta</span>
                        <p className="text-sm font-semibold text-slate-700 dark:text-slate-300 mt-0.5">
                          {(viewSchedule as any).costume}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Seção de Ensaio e Playlist da Escala (Ministro Principal) */}
              {isWorshipScale && (
                <div className="p-4 sm:p-6 bg-gradient-to-br from-blue-50/30 to-indigo-50/20 dark:from-blue-950/10 dark:to-indigo-950/5 border border-blue-100/40 dark:border-blue-900/20 rounded-2xl sm:rounded-[2rem] space-y-4 sm:space-y-5">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div>
                      <h4 className="text-xs font-black uppercase tracking-widest text-blue-900 dark:text-blue-400 flex items-center gap-2">
                        <Music className="w-4 h-4 text-indigo-500" /> Ensaio & Playlist de Estudo
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        Definidos pelo Ministro Principal para preparação espiritual e musical do grupo.
                      </p>
                    </div>
                    {((viewSchedule.roles?.mainMinister === user?.uid) || isSuperUser || canManageWorship) && (
                      <button
                        onClick={() => {
                          setPlaylistSchedule(viewSchedule);
                          setRehearsalDate(viewSchedule.rehearsalDate || "");
                          setRehearsalTime(viewSchedule.rehearsalTime || "");
                          setSelectedPlaylistSongs(viewSchedule.playlist || []);
                          setPlaylistSearchTerm("");
                          setIsPlaylistModalOpen(true);
                        }}
                        className="w-full sm:w-auto px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-700 dark:hover:bg-indigo-600 text-white text-xs font-bold rounded-xl shadow-md space-x-1.5 transition-all active:scale-95 flex items-center justify-center cursor-pointer"
                        id="btn-manage-playlist"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Gerenciar Playlist & Ensaio</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                    {/* Detalhes do Ensaio - Compacto e organizado (lg:col-span-4) */}
                    <div className="lg:col-span-4 p-4 sm:p-5 bg-white dark:bg-slate-900/60 rounded-2xl sm:rounded-3xl border border-slate-100 dark:border-slate-800 flex flex-col justify-between shadow-xs">
                      <div>
                        <div className="flex items-center gap-2 mb-3">
                          <span className="p-2 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-xl">
                            <Clock className="w-4 h-4" />
                          </span>
                          <div>
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                              Ensaio Agendado
                            </span>
                            <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300">
                              Data e Horário
                            </h5>
                          </div>
                        </div>

                        {viewSchedule.rehearsalDate ? (
                          <div className="p-4 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-100 dark:border-slate-800 space-y-1.5">
                            <p className="text-xs sm:text-sm font-black text-slate-800 dark:text-slate-100 capitalize">
                              {new Date(`${viewSchedule.rehearsalDate}T12:00:00`).toLocaleDateString("pt-BR", {
                                weekday: "long",
                                day: "numeric",
                                month: "long",
                              })}
                            </p>
                            <p className="text-xs text-indigo-600 dark:text-indigo-400 font-extrabold flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5" /> às {viewSchedule.rehearsalTime || "00:00"}
                            </p>
                          </div>
                        ) : (
                          <div className="p-6 bg-slate-50/60 dark:bg-slate-850/60 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-center">
                            <Clock className="w-6 h-6 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                            <p className="text-xs text-slate-400 font-medium">Nenhum ensaio agendado ainda.</p>
                          </div>
                        )}
                      </div>

                      {viewSchedule.rehearsalDate && (
                        <p className="text-[10px] text-slate-400 font-medium mt-3 italic">
                          Músicos escalados devem comparecer preparados.
                        </p>
                      )}
                    </div>

                    {/* Detalhes da Playlist - DESTAQUE PRINCIPAL (lg:col-span-8, muito mais visível) */}
                    <div className="lg:col-span-8 p-4 sm:p-6 bg-gradient-to-br from-indigo-50/50 via-white to-blue-50/30 dark:from-slate-900 dark:via-slate-900/90 dark:to-slate-850 rounded-2xl sm:rounded-3xl border-2 border-indigo-100 dark:border-indigo-900/40 shadow-sm space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-indigo-100/60 dark:border-slate-800 pb-3">
                        <div className="flex items-center gap-2.5">
                          <span className="p-2 sm:p-2.5 bg-indigo-600 text-white rounded-2xl shadow-md shadow-indigo-600/20 shrink-0">
                            <Music className="w-4 h-4" />
                          </span>
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-black text-slate-900 dark:text-slate-100 uppercase tracking-tight">
                                Músicas para Estudo
                              </h4>
                              <span className="px-2.5 py-0.5 bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-black rounded-full text-[10px]">
                                {viewSchedule.playlist?.length || 0} {viewSchedule.playlist?.length === 1 ? "música" : "músicas"}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                              Clique na música para abrir letra, cifra, áudio e quem a adicionou
                            </p>
                          </div>
                        </div>
                      </div>

                      {viewSchedule.playlist && viewSchedule.playlist.length > 0 ? (
                        <div className="space-y-2 sm:max-h-96 sm:overflow-y-auto pr-0 sm:pr-1.5 custom-scrollbar">
                          {viewSchedule.playlist.map((songId) => {
                            const songObj = songs.find((s) => s.id === songId) || personalSongs.find((s) => s.id === songId);
                            const songKey = songObj?.key?.trim();
                            return (
                              <div
                                key={songId}
                                onClick={() => handleOpenSongDetails(songId, songObj)}
                                className="group flex items-center justify-between p-3.5 bg-white dark:bg-slate-800/80 hover:bg-indigo-50/80 dark:hover:bg-indigo-950/50 rounded-2xl border border-slate-200/80 dark:border-slate-700/60 hover:border-indigo-300 dark:hover:border-indigo-600 transition-all cursor-pointer shadow-xs hover:shadow-md active:scale-[0.99]"
                                title="Clique para abrir informações da música"
                              >
                                <div className="flex items-center gap-3 min-w-0 flex-1">
                                  <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-700/60 group-hover:bg-indigo-600 group-hover:text-white text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors">
                                    <Music className="w-4 h-4" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <h5 className="font-extrabold text-sm text-slate-800 dark:text-slate-100 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
                                      {songObj?.title || `Música ID: ${songId.slice(0, 6)}...`}
                                    </h5>
                                    <p className="text-xs text-slate-400 dark:text-slate-400 font-medium truncate mt-0.5">
                                      {songObj?.artist || "Artista não informado"}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2.5 shrink-0 ml-3">
                                  {/* TOM da Música destacado */}
                                  <span className={cn(
                                    "px-2.5 py-1 rounded-xl text-xs font-black flex items-center gap-1 border transition-colors",
                                    songKey
                                      ? "bg-indigo-100 dark:bg-indigo-900/50 text-indigo-750 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                                      : "bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"
                                  )}>
                                    <span className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500">Tom:</span>
                                    <span>{songKey || "—"}</span>
                                  </span>

                                  {songObj?.bpm && (
                                    <span className="hidden sm:inline-block px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-bold rounded-lg">
                                      {songObj.bpm} BPM
                                    </span>
                                  )}

                                  <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 group-hover:bg-indigo-100 dark:group-hover:bg-indigo-900/60 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 flex items-center justify-center transition-all">
                                    <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="py-12 px-4 text-center bg-white/60 dark:bg-slate-900/40 rounded-2xl border border-dashed border-indigo-200 dark:border-slate-800">
                          <Music className="w-8 h-8 text-indigo-300 dark:text-indigo-700 mx-auto mb-2 opacity-60" />
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            Nenhuma música adicionada na playlist de estudo ainda.
                          </p>
                          <p className="text-[11px] text-slate-400 mt-1">
                            O Ministro Principal pode gerenciar e adicionar as músicas para ensaio.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Louvor / Worship details: Songs & Musicians */}
              {isWorshipScale ? (
                <>
                  {/* Repertório de Músicas */}
                  <div className="space-y-3">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 flex items-center gap-2">
                      <Music className="w-3.5 h-3.5" /> Repertório Musical ({viewSchedule.songs?.length || 0})
                    </h4>
                    {viewSchedule.songs && viewSchedule.songs.length > 0 ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {viewSchedule.songs.map((songId, sIdx) => {
                          const songObj = songs.find((s) => s.id === songId) || personalSongs.find((s) => s.id === songId);
                          const songKey = songObj?.key?.trim();
                          return (
                            <div
                              key={`${songId}-${sIdx}`}
                              onClick={() => handleOpenSongDetails(songId, songObj)}
                              className="group p-4 bg-slate-50 dark:bg-slate-800/40 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 border border-slate-100 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 rounded-2xl flex items-center justify-between cursor-pointer transition-all shadow-xs hover:shadow-md"
                              title="Clique para abrir detalhes da música"
                            >
                              <div className="min-w-0 flex-1 mr-2">
                                <p className="text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors truncate">
                                  {songObj?.title || `Música ID: ${songId}`}
                                </p>
                                {songObj?.artist && (
                                  <p className="text-[11px] text-slate-400 font-medium truncate mt-0.5">
                                    {songObj.artist}
                                  </p>
                                )}
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span className={cn(
                                  "px-2.5 py-1 rounded-xl text-xs font-black flex items-center gap-1 border transition-colors",
                                  songKey
                                    ? "bg-indigo-100 dark:bg-indigo-900/50 text-indigo-750 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800"
                                    : "bg-slate-200/70 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"
                                )}>
                                  <span className="text-[9px] font-bold uppercase text-slate-400">Tom:</span>
                                  <span>{songKey || "—"}</span>
                                </span>
                                {songObj?.bpm && (
                                  <span className="hidden sm:inline-block px-2 py-0.5 bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 rounded-md text-[9px] font-black">
                                    {songObj.bpm} BPM
                                  </span>
                                )}
                                <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all" />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-slate-400 italic">Nenhuma música escolhida para esta escala.</p>
                    )}
                  </div>

                  {/* Escala de Pessoas */}
                  <div className="space-y-4 pt-2">
                    <h4 className="text-[10px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500 flex items-center gap-2">
                      <Users className="w-3.5 h-3.5" /> Equipe Escalada
                    </h4>
                    <div className={`grid grid-cols-1 ${isWorshipScale ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-6`}>
                      
                      {/* Vocals column */}
                      <div className="space-y-3">
                        <h5 className="text-xs font-black border-b border-blue-100 dark:border-blue-900/30 pb-1 flex items-center gap-1 text-blue-800 dark:text-blue-400">
                          Vocais
                        </h5>
                        <div className="space-y-2">
                          {(() => {
                            const defaultVocals = [
                              { key: "mainMinister", label: "Ministro Principal" },
                              { key: "soprano", label: "Soprano" },
                              { key: "contralto", label: "Contralto" },
                              { key: "mezzoSoprano", label: "Mezzo" },
                              { key: "baritone", label: "Tenor/Baixo/Barít." },
                            ];
                            
                            const shownVocals = [...defaultVocals];
                            if (viewSchedule.roles) {
                              Object.keys(viewSchedule.roles).forEach((key) => {
                                let baseKey = key;
                                let suffix = "";
                                const match = key.match(/_(\d+)$/);
                                if (match) {
                                  suffix = " " + match[1];
                                  baseKey = key.replace(/_\d+$/, "");
                                }
                                
                                if (defaultVocals.some(v => v.key === baseKey) && !shownVocals.some(v => v.key === key)) {
                                  const baseLabel = defaultVocals.find(v => v.key === baseKey)?.label || baseKey;
                                  shownVocals.push({ key, label: baseLabel + suffix });
                                }
                              });
                            }

                            return shownVocals.filter((role) => {
                              if (role.key === "mainMinister") return true;
                              // Check if assigned
                              if (viewSchedule.roles?.[role.key]) return true;
                              
                              // Check if enabled in active profile
                              if (worshipScaleConfig) {
                                const viewProfileId = viewSchedule?.profileId || "padrao";
                                const viewProfile = worshipProfiles.find(p => p.id === viewProfileId) || worshipProfiles[0];
                                const viewProfileRoles = viewProfile?.roles || {};
                                
                                let baseKey = role.key;
                                if (role.key.match(/_\d+$/)) {
                                  baseKey = role.key.replace(/_\d+$/, "");
                                }
                                
                                const isEnabled = viewProfileRoles[baseKey]?.enabled || false;
                                const count = viewProfileRoles[baseKey]?.count || 1;
                                
                                const match = role.key.match(/_(\d+)$/);
                                if (match) {
                                  return isEnabled && parseInt(match[1]) <= count;
                                }
                                
                                return isEnabled;
                              }
                              return defaultVocals.some(d => d.key === role.key); 
                            }).map((role) => {
                              const uid = viewSchedule.roles?.[role.key];
                              const memberObj = uid ? members.find((m) => m.uid === uid) : null;
                              const nameStr = memberObj?.name || (uid ? "Membro" : "Vago");
                              return (
                                <div key={role.key} className="flex flex-col">
                                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none">{role.label}</span>
                                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                    <span className={`text-xs font-bold ${uid ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 italic'}`}>{nameStr}</span>
                                    {memberObj && (
                                      <WorshipRoleBadges member={memberObj} scheduleRoles={viewSchedule.roles} memberUid={uid} size="xs" />
                                    )}
                                    {uid && (
                                      <span
                                        className={cn(
                                          "px-1.5 py-0.5 rounded-md text-[9px] font-black inline-flex items-center gap-0.5",
                                          isMemberConfirmed(viewSchedule, uid)
                                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                                            : isMemberDeclined(viewSchedule, uid)
                                            ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50"
                                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/50 dark:border-slate-700/50"
                                        )}
                                      >
                                        {isMemberConfirmed(viewSchedule, uid) ? (
                                          <>
                                            <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                            <span>Presente</span>
                                          </>
                                        ) : isMemberDeclined(viewSchedule, uid) ? (
                                          <span>Ausente</span>
                                        ) : (
                                          <span>Pendente</span>
                                        )}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>
                      </div>
 
                      {/* Instruments column */}
                      <div className="space-y-3">
                        <h5 className="text-xs font-black border-b border-amber-100 dark:border-amber-900/30 pb-1 flex items-center gap-1 text-amber-700 dark:text-amber-400">
                          Instrumentos
                        </h5>
                        <div className="space-y-2">
                          {(() => {
                            const defaultInstruments = [
                              { key: "keyboardist", label: "Teclado" },
                              { key: "acousticGuitarist", label: "Violão" },
                              { key: "electricGuitarist", label: "Guitarra" },
                              { key: "bassist", label: "Baixo" },
                              { key: "drummer", label: "Bateria" },
                            ];
                            
                            // Add other keys present in custom metadata or viewSchedule.roles
                            const shownInstruments = [...defaultInstruments];
                            Object.entries(customRoleMetadata).forEach(([key, custom]) => {
                              if (!shownInstruments.some((r) => r.key === key)) {
                                shownInstruments.push({ key, label: custom.label });
                              }
                            });
                            
                            if (viewSchedule.roles) {
                              Object.keys(viewSchedule.roles).forEach((key) => {
                                let baseKey = key;
                                let suffix = "";
                                const match = key.match(/_(\d+)$/);
                                if (match) {
                                  suffix = " " + match[1];
                                  baseKey = key.replace(/_\d+$/, "");
                                }
                                
                                if (
                                  !shownInstruments.some((r) => r.key === key) &&
                                  !["mainMinister", "soprano", "contralto", "mezzoSoprano", "baritone"].includes(baseKey) &&
                                  !["audioTech", "projectionOperator", "mediaCreator", "socialMediaManager", "pcOperators", "socialMediaOperators", "photographyOperators", "cameraOperators"].includes(baseKey)
                                ) {
                                  const baseLabel = defaultInstruments.find(d => d.key === baseKey)?.label || customRoleMetadata[baseKey]?.label || baseKey;
                                  shownInstruments.push({ key, label: baseLabel + suffix });
                                }
                              });
                            }

                            return shownInstruments.filter((role) => {
                              // Check if assigned
                              if (viewSchedule.roles?.[role.key]) return true;

                              // Check if enabled in active profile
                              if (worshipScaleConfig) {
                                const viewProfileId = viewSchedule?.profileId || "padrao";
                                const viewProfile = worshipProfiles.find(p => p.id === viewProfileId) || worshipProfiles[0];
                                const viewProfileRoles = viewProfile?.roles || {};
                                
                                let baseKey = role.key;
                                if (role.key.match(/_\d+$/)) {
                                  baseKey = role.key.replace(/_\d+$/, "");
                                }
                                
                                const isEnabled = viewProfileRoles[baseKey]?.enabled || false;
                                const count = viewProfileRoles[baseKey]?.count || 1;
                                
                                const match = role.key.match(/_(\d+)$/);
                                if (match) {
                                  return isEnabled && parseInt(match[1]) <= count;
                                }
                                
                                return isEnabled;
                              }
                              
                              // Fallback if no config, show standard defaults
                              return defaultInstruments.some((d) => d.key === role.key);
                            }).map((role) => {
                              const uid = viewSchedule.roles?.[role.key];
                              const memberObj = uid ? members.find((m) => m.uid === uid) : null;
                              const nameStr = memberObj?.name || (uid ? "Membro" : "Vago");
                              return (
                                <div key={role.key} className="flex flex-col">
                                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none">{role.label}</span>
                                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                    <span className={`text-xs font-bold ${uid ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 italic'}`}>{nameStr}</span>
                                    {memberObj && (
                                      <WorshipRoleBadges member={memberObj} scheduleRoles={viewSchedule.roles} memberUid={uid} size="xs" />
                                    )}
                                    {uid && (
                                      <span
                                        className={cn(
                                          "px-1.5 py-0.5 rounded-md text-[9px] font-black inline-flex items-center gap-0.5",
                                          isMemberConfirmed(viewSchedule, uid)
                                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                                            : isMemberDeclined(viewSchedule, uid)
                                            ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50"
                                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/50 dark:border-slate-700/50"
                                        )}
                                      >
                                        {isMemberConfirmed(viewSchedule, uid) ? (
                                          <>
                                            <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                            <span>Presente</span>
                                          </>
                                        ) : isMemberDeclined(viewSchedule, uid) ? (
                                          <span>Ausente</span>
                                        ) : (
                                          <span>Pendente</span>
                                        )}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            });
                          })()}
                        </div>
                      </div>

                      {/* Crew / Multimedia support column */}
                      {!isWorshipScale && (
                        <div className="space-y-3">
                          <h5 className="text-xs font-black border-b border-purple-100 dark:border-purple-900/30 pb-1 flex items-center gap-1 text-purple-800 dark:text-purple-400">
                            Suporte & Mídia
                          </h5>
                          <div className="space-y-2">
                            {[
                              { key: "audioTech", label: "Som / Áudio", arrayKeys: [] },
                              { key: "projectionOperator", label: "Projeção", arrayKeys: ["pcOperators"] },
                              { key: "mediaCreator", label: "Mídia / Câmeras", arrayKeys: ["cameraOperators", "photographyOperators"] },
                              { key: "socialMediaManager", label: "Social Media", arrayKeys: ["socialMediaOperators"] },
                            ].map((role) => {
                              const uid = viewSchedule.roles?.[role.key];
                              let nameStr = "";
                              let hasAssigned = false;

                              if (uid) {
                                nameStr = members.find((m) => m.uid === uid)?.name || "Membro";
                                hasAssigned = true;
                              } else if (role.arrayKeys.length > 0) {
                                const uids: string[] = [];
                                role.arrayKeys.forEach((ak) => {
                                  const arr = (viewSchedule.roles as any)?.[ak];
                                  if (Array.isArray(arr)) {
                                    uids.push(...arr);
                                  }
                                });
                                const validUids = uids.filter(Boolean);
                                if (validUids.length > 0) {
                                  nameStr = validUids
                                    .map((id) => members.find((m) => m.uid === id)?.name || "Membro")
                                    .join(", ");
                                  hasAssigned = true;
                                }
                              }

                              if (!hasAssigned) {
                                nameStr = "Vago";
                              }

                              return (
                                <div key={role.key} className="flex flex-col">
                                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest leading-none">{role.label}</span>
                                  <span className={`text-xs font-bold mt-1 ${hasAssigned ? 'text-slate-800 dark:text-slate-200' : 'text-slate-400 italic'}`}>{nameStr}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                    </div>
                  </div>

                  {/* Escala do Ministério de Mídia (No final / parte de baixo da escala) */}
                  <div className="pt-8 border-t-2 border-dashed border-slate-200/90 dark:border-slate-800 space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-purple-50/80 via-indigo-50/40 to-slate-50/60 dark:from-purple-950/20 dark:via-indigo-950/15 dark:to-slate-900/40 p-4 sm:p-5 rounded-3xl border border-purple-100/90 dark:border-purple-900/40 shadow-2xs">
                      <div className="flex items-center gap-3">
                        <div className="p-3 bg-purple-600 text-white rounded-2xl shadow-md shadow-purple-600/25 shrink-0">
                          <Monitor className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-slate-100">
                              Escala do Ministério de Mídia
                            </h4>
                            <span className="px-2.5 py-0.5 bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-black rounded-full text-[10px]">
                              {getMediaRolesForDisplay().reduce((acc, r) => acc + getMediaUids(r.keys).length, 0)} {getMediaRolesForDisplay().reduce((acc, r) => acc + getMediaUids(r.keys).length, 0) === 1 ? "escalado" : "escalados"}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                            Equipe técnica de som, projeção, transmissão, fotografia e câmeras escalada para este culto.
                          </p>
                        </div>
                      </div>

                      {canManageMultimedia && (
                        <button
                          type="button"
                          onClick={() => {
                            const matching = matchingMultimediaSchedule || viewSchedule;
                            setEditingSchedule(matching);
                            setMultimediaDate(matching.date.split("T")[0]);
                            setMultimediaLocationType(matching.locationType || "internal");
                            setMultimediaLocationName(matching.locationName || "");
                            setMultimediaServiceId(matching.serviceId || "");
                            setMultimediaNotes(matching.multimediaNotes || "");

                            const newForm: Record<string, string[]> = {};
                            getMediaRolesForDisplay().forEach((r) => {
                              newForm[r.configKey] = getMediaUids(r.keys);
                            });
                            setMultimediaRolesForm(newForm);
                            setIsMultimediaModalOpen(true);
                          }}
                          className="self-start sm:self-auto px-4 py-2 bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Gerenciar Mídia</span>
                        </button>
                      )}
                    </div>

                    {/* Grid das Funções da Mídia */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {getMediaRolesForDisplay().map((role) => {
                        const uids = getMediaUids(role.keys);
                        const RoleIcon = role.icon;
                        return (
                          <div
                            key={role.configKey}
                            className="p-4 bg-slate-50/70 dark:bg-slate-850/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2.5 shadow-2xs hover:border-purple-200 dark:hover:border-purple-900/50 transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2">
                              <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5 truncate">
                                <RoleIcon className={`w-3.5 h-3.5 ${role.color} shrink-0`} />
                                <span className="truncate">{role.title}</span>
                              </span>
                              <span className={`px-2 py-0.5 rounded-md text-[9px] font-extrabold border shrink-0 ${uids.length > 0 ? role.bgBadge : "bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"}`}>
                                {uids.length > 0 ? `${uids.length} ${uids.length === 1 ? "operador" : "operadores"}` : "Vago"}
                              </span>
                            </div>

                            <div className="space-y-1.5">
                              {uids.length === 0 ? (
                                <span className="text-xs text-slate-400 italic font-medium block py-1">
                                  Nenhum operador alocado
                                </span>
                              ) : (
                                uids.map((uid, idx) => {
                                  const memberObj = members.find((m) => m.uid === uid);
                                  return (
                                    <div
                                      key={`${uid}-${idx}`}
                                      className="flex items-center gap-2 p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-2xs"
                                    >
                                      <div className="w-6 h-6 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 font-black text-[10px] flex items-center justify-center shrink-0">
                                        {memberObj?.name ? memberObj.name.charAt(0).toUpperCase() : "M"}
                                      </div>
                                      <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate flex-1">
                                        {memberObj?.name || "Membro"}
                                      </span>
                                      <span
                                        className={cn(
                                          "px-1.5 py-0.5 rounded-md text-[9px] font-black inline-flex items-center gap-0.5",
                                          isMemberConfirmed(viewSchedule, uid)
                                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                                            : isMemberDeclined(viewSchedule, uid)
                                            ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50"
                                            : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/50 dark:border-slate-700/50"
                                        )}
                                      >
                                        {isMemberConfirmed(viewSchedule, uid) ? (
                                          <>
                                            <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                            <span>Presente</span>
                                          </>
                                        ) : isMemberDeclined(viewSchedule, uid) ? (
                                          <span>Ausente</span>
                                        ) : (
                                          <span>Pendente</span>
                                        )}
                                      </span>
                                    </div>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : isDanceScale ? (
                /* Dance scale: list of dancers & roles */
                <div className="space-y-5 pt-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-rose-50/80 via-pink-50/40 to-slate-50/60 dark:from-rose-950/20 dark:via-pink-950/15 dark:to-slate-900/40 p-4 sm:p-5 rounded-3xl border border-rose-100/90 dark:border-rose-900/40 shadow-2xs">
                    <div className="flex items-center gap-3">
                      <div className="p-3 bg-rose-600 text-white rounded-2xl shadow-md shadow-rose-600/25 shrink-0">
                        <BallerinaIcon className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-slate-100">
                            Equipe de Dança Escalada
                          </h4>
                          <span className="px-2.5 py-0.5 bg-rose-100 dark:bg-rose-900/60 text-rose-700 dark:text-rose-300 font-black rounded-full text-[10px]">
                            {getDanceRolesForDisplay().reduce((acc, r) => acc + getDanceUids(r.keys).length, 0)} {getDanceRolesForDisplay().reduce((acc, r) => acc + getDanceUids(r.keys).length, 0) === 1 ? "escalado" : "escalados"}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                          Ministrantes, dançarinos(as), coreografia e figurino distribuídos para este culto ou apresentação.
                        </p>
                      </div>
                    </div>

                    {canManageDance && (
                      <button
                        type="button"
                        onClick={() => {
                          const matching = matchingDanceSchedule || viewSchedule;
                          handleOpenDanceModal(matching);
                        }}
                        className="self-start sm:self-auto px-4 py-2 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Gerenciar Dança</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {getDanceRolesForDisplay().map((role) => {
                      const uids = getDanceUids(role.keys);
                      const RoleIcon = role.icon;
                      return (
                        <div
                          key={role.configKey}
                          className="p-4 bg-slate-50/70 dark:bg-slate-850/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2.5 shadow-2xs"
                        >
                          <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2">
                            <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5 truncate">
                              <RoleIcon className={`w-3.5 h-3.5 ${role.color} shrink-0`} />
                              <span className="truncate">{role.title}</span>
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[9px] font-extrabold border shrink-0 ${uids.length > 0 ? role.bgBadge : "bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"}`}>
                              {uids.length > 0 ? `${uids.length} ${uids.length === 1 ? "membro" : "membros"}` : "Vago"}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            {uids.length === 0 ? (
                              <span className="text-xs text-slate-400 italic font-medium block py-1">
                                Nenhum integrante alocado
                              </span>
                            ) : (
                              uids.map((uid, idx) => {
                                const memberObj = members.find((m) => m.uid === uid);
                                return (
                                  <div
                                    key={`${uid}-${idx}`}
                                    className="flex items-center gap-2 p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-2xs"
                                  >
                                    <div className="w-6 h-6 rounded-lg bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-black text-[10px] flex items-center justify-center shrink-0">
                                      {memberObj?.name ? memberObj.name.charAt(0).toUpperCase() : "M"}
                                    </div>
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate flex-1">
                                      {memberObj?.name || "Membro"}
                                    </span>
                                    <span
                                      className={cn(
                                        "px-1.5 py-0.5 rounded-md text-[9px] font-black inline-flex items-center gap-0.5",
                                        isMemberConfirmed(viewSchedule, uid)
                                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                                          : isMemberDeclined(viewSchedule, uid)
                                          ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50"
                                          : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 border border-slate-200/50 dark:border-slate-700/50"
                                      )}
                                    >
                                      {isMemberConfirmed(viewSchedule, uid) ? (
                                        <>
                                          <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                                          <span>Presente</span>
                                        </>
                                      ) : isMemberDeclined(viewSchedule, uid) ? (
                                        <span>Ausente</span>
                                      ) : (
                                        <span>Pendente</span>
                                      )}
                                    </span>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Músicas do Ministério de Louvor para a Dança (Mesmo dia e culto) */}
                  <div className="pt-8 border-t-2 border-dashed border-rose-200/90 dark:border-rose-900/40 space-y-5">
                    {/* Header da Seção de Músicas do Louvor */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-rose-50/90 via-pink-50/50 to-indigo-50/50 dark:from-rose-950/30 dark:via-pink-950/20 dark:to-indigo-950/30 p-5 rounded-3xl border border-rose-200/80 dark:border-rose-900/50 shadow-2xs">
                      <div className="flex items-center gap-3.5">
                        <div className="p-3 bg-gradient-to-br from-rose-600 to-pink-600 text-white rounded-2xl shadow-md shadow-rose-600/25 shrink-0">
                          <Music className="w-5 h-5" />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                              <span>Músicas do Louvor para a Dança</span>
                            </h4>
                            <span className="px-2.5 py-0.5 bg-rose-100 dark:bg-rose-900/70 text-rose-700 dark:text-rose-300 font-black rounded-full text-[10px]">
                              {allWorshipSongIdsForDance.length} {allWorshipSongIdsForDance.length === 1 ? "música escalada" : "músicas escaladas"}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
                            Repertório e playlist que o Ministério de Louvor tocará neste mesmo culto. Acesso completo para sincronizar passos e coreografias.
                          </p>
                        </div>
                      </div>

                      {allWorshipSongIdsForDance.length > 0 && (
                        <button
                          type="button"
                          onClick={handleCopyDancePlaylist}
                          className="self-start sm:self-auto px-4 py-2 bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
                          title="Copiar lista de músicas para WhatsApp do grupo de dança"
                        >
                          {copiedDancePlaylist ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">Copiada!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-rose-600" />
                              <span>Copiar Playlist</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Metadados do Louvor: Ministro, Banda, Ensaio */}
                    {worshipScheduleForDay && (
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        {worshipMinisterName && (
                          <span className="px-3 py-1 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-900/40 rounded-xl font-bold flex items-center gap-1.5 text-[11px]">
                            <UserIcon className="w-3 h-3 text-indigo-500" />
                            <span>Ministro do Louvor: {worshipMinisterName}</span>
                          </span>
                        )}
                        {worshipBandName && (
                          <span className="px-3 py-1 bg-amber-50/70 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/40 rounded-xl font-bold flex items-center gap-1.5 text-[11px]">
                            <Users className="w-3 h-3 text-amber-500" />
                            <span>Banda: {worshipBandName}</span>
                          </span>
                        )}
                        {worshipScheduleForDay.rehearsalDate && (
                          <span className="px-3 py-1 bg-purple-50/70 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300 border border-purple-200/80 dark:border-purple-900/40 rounded-xl font-bold flex items-center gap-1.5 text-[11px]">
                            <Clock className="w-3 h-3 text-purple-500" />
                            <span>Ensaio Geral do Louvor: {new Date(`${worshipScheduleForDay.rehearsalDate}T12:00:00`).toLocaleDateString("pt-BR", { day: "numeric", month: "short" })} às {worshipScheduleForDay.rehearsalTime || "00:00"}</span>
                          </span>
                        )}
                      </div>
                    )}

                    {/* Barra de Busca de Músicas (quando há 3 ou mais músicas) */}
                    {allWorshipSongIdsForDance.length >= 3 && (
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={dancePlaylistSearchTerm}
                          onChange={(e) => setDancePlaylistSearchTerm(e.target.value)}
                          placeholder="Filtrar por nome da música, cantor ou tom..."
                          className="w-full bg-white dark:bg-slate-800/90 border border-slate-200/90 dark:border-slate-700/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs outline-none focus:ring-2 focus:ring-rose-500/20 font-medium placeholder:text-slate-400"
                        />
                        {dancePlaylistSearchTerm && (
                          <button
                            type="button"
                            onClick={() => setDancePlaylistSearchTerm("")}
                            className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs font-bold"
                          >
                            Limpar
                          </button>
                        )}
                      </div>
                    )}

                    {/* Lista de Músicas */}
                    {allWorshipSongIdsForDance.length > 0 ? (
                      <div className="space-y-2 sm:max-h-96 sm:overflow-y-auto pr-0 sm:pr-1.5 custom-scrollbar">
                        {filteredDanceWorshipSongIds.length > 0 ? (
                          filteredDanceWorshipSongIds.map((songId, idx) => {
                            const songObj = songs.find((s) => s.id === songId) || personalSongs.find((s) => s.id === songId);
                            const songKey = songObj?.key?.trim();
                            const isStudyPlaylist = danceWorshipPlaylistIds.includes(songId);
                            const isDanceChoreo = (viewSchedule as any)?.choreography &&
                              songObj?.title &&
                              (viewSchedule as any).choreography.toLowerCase().includes(songObj.title.toLowerCase().trim()) &&
                              songObj.title.trim().length > 2;

                            return (
                              <div
                                key={`dance-worship-song-${songId}-${idx}`}
                                onClick={() => handleOpenSongDetails(songId, songObj)}
                                className={cn(
                                  "group flex items-center justify-between p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer shadow-2xs hover:shadow-md active:scale-[0.99]",
                                  isDanceChoreo
                                    ? "bg-rose-50/80 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 hover:border-rose-400"
                                    : "bg-white dark:bg-slate-800/80 hover:bg-rose-50/40 dark:hover:bg-rose-950/20 border-slate-200/80 dark:border-slate-700/60 hover:border-rose-200 dark:hover:border-rose-800/60"
                                )}
                                title="Clique para abrir cifra, letra completa e detalhes da música"
                              >
                                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                                  <div className={cn(
                                    "w-8 h-8 rounded-xl flex items-center justify-center font-black text-xs shrink-0 transition-colors",
                                    isDanceChoreo
                                      ? "bg-rose-600 text-white shadow-xs"
                                      : "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-100 dark:border-rose-900/40 group-hover:bg-rose-600 group-hover:text-white"
                                  )}>
                                    {idx + 1}
                                  </div>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h5 className="font-extrabold text-sm text-slate-800 dark:text-slate-100 group-hover:text-rose-700 dark:group-hover:text-rose-400 transition-colors truncate">
                                        {songObj?.title || `Música ID: ${songId.slice(0, 8)}...`}
                                      </h5>
                                      {isDanceChoreo && (
                                        <span className="px-2 py-0.5 bg-rose-200 dark:bg-rose-900 text-rose-900 dark:text-rose-200 rounded-md text-[9px] font-black uppercase tracking-wider flex items-center gap-1">
                                          <Sparkles className="w-2.5 h-2.5 text-rose-600 dark:text-rose-300" /> Coreografia do Dia
                                        </span>
                                      )}
                                      {isStudyPlaylist && (
                                        <span className="px-2 py-0.5 bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 rounded-md text-[9px] font-black uppercase tracking-wider">
                                          Playlist de Estudo
                                        </span>
                                      )}
                                    </div>

                                    <p className="text-xs text-slate-400 dark:text-slate-400 font-medium truncate mt-0.5">
                                      {songObj?.artist || "Artista não informado"}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2.5 shrink-0 ml-3">
                                  {/* Tom da Música */}
                                  <span className={cn(
                                    "px-2.5 py-1 rounded-xl text-xs font-black flex items-center gap-1 border transition-colors",
                                    songKey
                                      ? "bg-rose-50 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                                      : "bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"
                                  )}>
                                    <span className="text-[9px] font-bold uppercase text-slate-400 dark:text-slate-500">Tom:</span>
                                    <span>{songKey || "—"}</span>
                                  </span>

                                  {songObj?.bpm && (
                                    <span className="hidden sm:inline-block px-2 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-[10px] font-bold rounded-lg border border-slate-200/60 dark:border-slate-700/60">
                                      {songObj.bpm} BPM
                                    </span>
                                  )}

                                  {songObj?.link && (
                                    <a
                                      href={songObj.link}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="p-1.5 bg-slate-100 hover:bg-rose-100 dark:bg-slate-800 dark:hover:bg-rose-950/60 text-slate-600 hover:text-rose-600 dark:text-slate-300 rounded-lg transition-colors cursor-pointer"
                                      title="Abrir Áudio / Vídeo da música"
                                    >
                                      <Play className="w-3.5 h-3.5 fill-current" />
                                    </a>
                                  )}

                                  <div className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 group-hover:bg-rose-100 dark:group-hover:bg-rose-900/60 text-slate-400 group-hover:text-rose-600 dark:group-hover:text-rose-300 flex items-center justify-center transition-all">
                                    <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        ) : (
                          <div className="p-6 text-center bg-white dark:bg-slate-850 rounded-2xl border border-slate-200/80 dark:border-slate-800">
                            <p className="text-xs font-semibold text-slate-500">Nenhuma música encontrada com &quot;{dancePlaylistSearchTerm}&quot;</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="p-8 sm:p-10 text-center bg-slate-50/70 dark:bg-slate-850/50 rounded-3xl border border-dashed border-rose-200/90 dark:border-rose-900/40 space-y-3">
                        <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-500 dark:text-rose-400 flex items-center justify-center border border-rose-100 dark:border-rose-900/40">
                          <Music className="w-6 h-6" />
                        </div>
                        <div>
                          <h5 className="font-bold text-sm text-slate-800 dark:text-slate-200">
                            Nenhuma música adicionada na escala de louvor deste dia
                          </h5>
                          <p className="text-xs text-slate-400 dark:text-slate-500 max-w-md mx-auto mt-1 leading-relaxed">
                            Assim que o Ministério de Louvor definir as músicas do culto ({new Date(viewSafeDate).toLocaleDateString("pt-BR")}), a playlist completa aparecerá aqui automaticamente para que as integrantes da dança tenham acesso a todas as músicas do período de louvor.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                /* Multimedia / Media scale: list of operators */
                <div className="space-y-5 pt-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-purple-50/80 via-indigo-50/40 to-slate-50/60 dark:from-purple-950/20 dark:via-indigo-950/15 dark:to-slate-900/40 p-4 sm:p-5 rounded-3xl border border-purple-100/90 dark:border-purple-900/40 shadow-2xs">
                    <div className="flex items-center gap-3">
                      <div className="p-3 bg-purple-600 text-white rounded-2xl shadow-md shadow-purple-600/25 shrink-0">
                        <Monitor className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-black uppercase tracking-tight text-slate-900 dark:text-slate-100">
                            Operadores Escalados
                          </h4>
                          <span className="px-2.5 py-0.5 bg-purple-100 dark:bg-purple-900/60 text-purple-700 dark:text-purple-300 font-black rounded-full text-[10px]">
                            {getMediaRolesForDisplay().reduce((acc, r) => acc + getMediaUids(r.keys).length, 0)} {getMediaRolesForDisplay().reduce((acc, r) => acc + getMediaUids(r.keys).length, 0) === 1 ? "escalado" : "escalados"}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                          Funções técnicas distribuídas para som, projeção, transmissão, fotografia e câmeras.
                        </p>
                      </div>
                    </div>

                    {canManageMultimedia && (
                      <button
                        type="button"
                        onClick={() => {
                          const matching = matchingMultimediaSchedule || viewSchedule;
                          setEditingSchedule(matching);
                          setMultimediaDate(matching.date.split("T")[0]);
                          setMultimediaLocationType(matching.locationType || "internal");
                          setMultimediaLocationName(matching.locationName || "");
                          setMultimediaServiceId(matching.serviceId || "");
                          setMultimediaNotes(matching.multimediaNotes || "");

                          const newForm: Record<string, string[]> = {};
                          getMediaRolesForDisplay().forEach((r) => {
                            newForm[r.configKey] = getMediaUids(r.keys);
                          });
                          setMultimediaRolesForm(newForm);
                          setIsMultimediaModalOpen(true);
                        }}
                        className="self-start sm:self-auto px-4 py-2 bg-white dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 rounded-xl text-xs font-bold transition-all shadow-2xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span>Gerenciar Escala</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                    {getMediaRolesForDisplay().map((role) => {
                      const uids = getMediaUids(role.keys);
                      const RoleIcon = role.icon;
                      return (
                        <div
                          key={role.configKey}
                          className="p-4 bg-slate-50/70 dark:bg-slate-850/60 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2.5 shadow-2xs"
                        >
                          <div className="flex items-center justify-between gap-2 border-b border-slate-200/60 dark:border-slate-800 pb-2">
                            <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center gap-1.5 truncate">
                              <RoleIcon className={`w-3.5 h-3.5 ${role.color} shrink-0`} />
                              <span className="truncate">{role.title}</span>
                            </span>
                            <span className={`px-2 py-0.5 rounded-md text-[9px] font-extrabold border shrink-0 ${uids.length > 0 ? role.bgBadge : "bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"}`}>
                              {uids.length > 0 ? `${uids.length} ${uids.length === 1 ? "operador" : "operadores"}` : "Vago"}
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            {uids.length === 0 ? (
                              <span className="text-xs text-slate-400 italic font-medium block py-1">
                                Nenhum operador alocado
                              </span>
                            ) : (
                              uids.map((uid, idx) => {
                                const memberObj = members.find((m) => m.uid === uid);
                                return (
                                  <div
                                    key={`${uid}-${idx}`}
                                    className="flex items-center gap-2 p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-100 dark:border-slate-700/60 shadow-2xs"
                                  >
                                    <div className="w-6 h-6 rounded-lg bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 font-black text-[10px] flex items-center justify-center shrink-0">
                                      {memberObj?.name ? memberObj.name.charAt(0).toUpperCase() : "M"}
                                    </div>
                                    <span className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate flex-1">
                                      {memberObj?.name || "Membro"}
                                    </span>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Footer / Action */}
            <div className="border-t border-slate-100 dark:border-slate-800 pt-6 mt-6 flex justify-end">
              <button
                onClick={() => setSelectedScheduleForView(null)}
                className="bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800 dark:hover:bg-slate-700 px-8 py-3 rounded-2xl text-xs font-black uppercase tracking-widest transition-all shadow-md active:scale-95"
              >
                Fechar
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Pop-up de Lançamento de Presença Individual dos Integrantes */}
      {isAttendanceModalOpen && viewSchedule && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-6 transition-all animate-fadeIn">
          {/* Backdrop */}
          <div
            onClick={() => setIsAttendanceModalOpen(false)}
            className="absolute inset-0 bg-slate-950/70 dark:bg-slate-950/85 backdrop-blur-md transition-opacity"
          />

          {/* Modal Container */}
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 shadow-2xl p-6 sm:p-8 overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-blue-700 text-white flex items-center justify-center shadow-lg shadow-blue-500/25 shrink-0">
                  <Users className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/60 dark:border-blue-900/60">
                      {isScaleWorshipMinister ? "Ministro de Louvor" : "Líder do Ministério"}
                    </span>
                    <span className="text-xs text-slate-400 dark:text-slate-500 font-bold">
                      {viewSchedule.ministry === "dance"
                        ? "Ministério de Dança"
                        : viewSchedule.ministry === "multimedia"
                        ? "Equipe de Multimídia"
                        : "Ministério de Louvor"}
                    </span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-display font-black text-slate-900 dark:text-slate-100 mt-1">
                    Lançar Presença dos Integrantes
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                    {new Date(`${viewSchedule.date}T12:00:00`).toLocaleDateString("pt-BR", {
                      weekday: "long",
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsAttendanceModalOpen(false)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Quick Status Bar */}
            {(() => {
              const total = viewScheduleMemberUids.length;
              const confirmed = viewScheduleMemberUids.filter((uid) => isMemberConfirmed(viewSchedule, uid)).length;
              const declined = viewScheduleMemberUids.filter((uid) => isMemberDeclined(viewSchedule, uid)).length;
              const pending = Math.max(0, total - confirmed - declined);

              return (
                <div className="pt-4 pb-2 shrink-0 space-y-3">
                  <div className="grid grid-cols-4 gap-2 sm:gap-3 text-center">
                    <div className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-850 border border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] uppercase font-black text-slate-400 tracking-wider block">Total</span>
                      <span className="text-base sm:text-lg font-black text-slate-800 dark:text-slate-200">{total}</span>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/40">
                      <span className="text-[10px] uppercase font-black text-emerald-600 dark:text-emerald-400 tracking-wider block">Presentes</span>
                      <span className="text-base sm:text-lg font-black text-emerald-700 dark:text-emerald-300">{confirmed}</span>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-100 dark:border-rose-900/40">
                      <span className="text-[10px] uppercase font-black text-rose-600 dark:text-rose-400 tracking-wider block">Ausentes</span>
                      <span className="text-base sm:text-lg font-black text-rose-700 dark:text-rose-300">{declined}</span>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/40">
                      <span className="text-[10px] uppercase font-black text-amber-600 dark:text-amber-400 tracking-wider block">Pendentes</span>
                      <span className="text-base sm:text-lg font-black text-amber-700 dark:text-amber-300">{pending}</span>
                    </div>
                  </div>

                  {/* Feedback Toast */}
                  {bulkPresenceFeedback && (
                    <div className={`p-2.5 rounded-xl text-xs font-bold flex items-center gap-2 ${
                      bulkPresenceFeedback.type === "success"
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300"
                        : "bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300"
                    }`}>
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{bulkPresenceFeedback.message}</span>
                    </div>
                  )}

                  {/* Top Action Buttons & Search */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={handleLaunchAllAttendance}
                        disabled={isBulkConfirmingAttendance || total === 0}
                        className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-xs font-black shadow-xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer disabled:opacity-60"
                        title="Marcar presença de todos os integrantes de uma vez só"
                      >
                        {isBulkConfirmingAttendance ? (
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>Lançar Presença de Todos</span>
                      </button>

                      {(confirmed > 0 || declined > 0) && (
                        <button
                          type="button"
                          onClick={handleResetAllAttendance}
                          disabled={isBulkConfirmingAttendance}
                          className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          title="Redefinir presenças de todos para pendente"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Redefinir</span>
                        </button>
                      )}
                    </div>

                    {total > 4 && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={attendanceSearchTerm}
                          onChange={(e) => setAttendanceSearchTerm(e.target.value)}
                          placeholder="Buscar integrante..."
                          className="w-full sm:w-48 pl-8 pr-3 py-1.5 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 dark:text-slate-200 placeholder:text-slate-400"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Scrollable Members List */}
            <div className="flex-1 overflow-y-auto pr-1 my-3 custom-scrollbar space-y-2">
              {(() => {
                const term = attendanceSearchTerm.trim().toLowerCase();
                const filteredUids = viewScheduleMemberUids.filter((uid) => {
                  if (!term) return true;
                  const mObj = members.find((m) => m.uid === uid);
                  const name = mObj?.name || (uid === user?.uid ? (userData?.name || user?.displayName || "") : "");
                  const roles = getScheduleMemberRoles(viewSchedule, uid).join(" ");
                  return name.toLowerCase().includes(term) || roles.toLowerCase().includes(term);
                });

                if (viewScheduleMemberUids.length === 0) {
                  return (
                    <div className="p-8 text-center bg-slate-50 dark:bg-slate-850 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 space-y-2">
                      <Users className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                      <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                        Nenhum integrante cadastrado nesta escala.
                      </p>
                    </div>
                  );
                }

                if (filteredUids.length === 0) {
                  return (
                    <div className="p-6 text-center bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-200 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-500">
                        Nenhum integrante encontrado com &quot;{attendanceSearchTerm}&quot;.
                      </p>
                    </div>
                  );
                }

                return filteredUids.map((uid) => {
                  const mObj = members.find((m) => m.uid === uid);
                  const mName = mObj?.name || (uid === user?.uid ? (userData?.name || user?.displayName || "Integrante") : "Integrante");
                  const roles = getScheduleMemberRoles(viewSchedule, uid);
                  const isConfirmed = isMemberConfirmed(viewSchedule, uid);
                  const isDeclined = isMemberDeclined(viewSchedule, uid);
                  const confData = (viewSchedule as any).confirmations?.[uid];
                  const isUpdating = updatingAttendanceUid === uid;

                  return (
                    <div
                      key={uid}
                      className={cn(
                        "p-3 sm:p-3.5 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                        isConfirmed
                          ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/80 dark:border-emerald-800/40"
                          : isDeclined
                          ? "bg-rose-50/50 dark:bg-rose-950/20 border-rose-200/80 dark:border-rose-800/40"
                          : "bg-slate-50/70 dark:bg-slate-850/60 border-slate-200/70 dark:border-slate-800/60"
                      )}
                    >
                      {/* Member Info */}
                      <div className="flex items-center gap-3 min-w-0">
                        {mObj?.photoURL ? (
                          <img
                            src={mObj.photoURL}
                            alt={mName}
                            className="w-10 h-10 rounded-xl object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                        ) : (
                          <div className={cn(
                            "w-10 h-10 rounded-xl flex items-center justify-center font-black text-xs text-white shrink-0 shadow-xs",
                            isConfirmed
                              ? "bg-gradient-to-tr from-emerald-600 to-teal-600"
                              : isDeclined
                              ? "bg-gradient-to-tr from-rose-600 to-pink-600"
                              : "bg-gradient-to-tr from-slate-600 to-slate-700"
                          )}>
                            {mName.substring(0, 2).toUpperCase()}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-black text-slate-800 dark:text-slate-100 truncate">
                              {mName}
                            </span>
                            {uid === user?.uid && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                                Você
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                            {roles.map((r, rIdx) => (
                              <span
                                key={rIdx}
                                className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700/60"
                              >
                                {r}
                              </span>
                            ))}

                            {/* Status Pill */}
                            <span
                              className={cn(
                                "text-[10px] font-black px-2 py-0.5 rounded-md inline-flex items-center gap-1",
                                isConfirmed
                                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                                  : isDeclined
                                  ? "bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-200 dark:border-rose-800"
                                  : "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                              )}
                            >
                              {isConfirmed ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                  <span>Presente</span>
                                </>
                              ) : isDeclined ? (
                                <>
                                  <X className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                                  <span>Ausente</span>
                                </>
                              ) : (
                                <span>Pendente</span>
                              )}
                            </span>
                          </div>

                          {confData?.confirmedBy && (
                            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-1 italic">
                              Registrado por {confData.confirmedBy}
                              {confData.confirmedAt && (
                                <> às {new Date(confData.confirmedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</>
                              )}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Action Buttons for this Member */}
                      <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                        {isUpdating ? (
                          <div className="px-4 py-2 flex items-center justify-center">
                            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                          </div>
                        ) : (
                          <>
                            {/* Botão Presente */}
                            <button
                              type="button"
                              onClick={() => handleSetMemberAttendance(uid, "confirmed")}
                              className={cn(
                                "px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1 cursor-pointer active:scale-95",
                                isConfirmed
                                  ? "bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-500/40"
                                  : "bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 border border-slate-200 dark:border-slate-700"
                              )}
                              title={`Marcar ${mName} como presente`}
                            >
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                              <span>Presente</span>
                            </button>

                            {/* Botão Ausente */}
                            <button
                              type="button"
                              onClick={() => handleSetMemberAttendance(uid, "declined")}
                              className={cn(
                                "px-3 py-1.5 rounded-xl text-xs font-black transition-all flex items-center gap-1 cursor-pointer active:scale-95",
                                isDeclined
                                  ? "bg-rose-600 text-white shadow-sm ring-2 ring-rose-500/40"
                                  : "bg-white dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 dark:text-slate-200 hover:text-rose-700 dark:hover:text-rose-300 border border-slate-200 dark:border-slate-700"
                              )}
                              title={`Marcar ${mName} como ausente`}
                            >
                              <X className="w-3.5 h-3.5 text-rose-500" />
                              <span>Ausente</span>
                            </button>

                            {/* Botão Redefinir para Pendente (se já confirmado ou ausente) */}
                            {(isConfirmed || isDeclined) && (
                              <button
                                type="button"
                                onClick={() => handleSetMemberAttendance(uid, "pending")}
                                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                                title="Redefinir para pendente"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                });
              })()}
            </div>

            {/* Footer */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
              <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                {viewScheduleMemberUids.filter((uid) => isMemberConfirmed(viewSchedule, uid)).length} de {viewScheduleMemberUids.length} presentes
              </span>

              <button
                type="button"
                onClick={() => setIsAttendanceModalOpen(false)}
                className="px-6 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-black uppercase tracking-wider transition-all shadow-sm active:scale-95 cursor-pointer"
              >
                Concluir
              </button>
            </div>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
          <div
            onClick={() => setIsModalOpen(false)}
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-md"
          />
          <div className="relative w-full max-w-4xl bg-white dark:bg-slate-900 rounded-[3rem] shadow-2xl p-12 overflow-hidden flex flex-col max-h-[90vh]">
            <h2 className="text-3xl font-display font-bold text-slate-800 dark:text-slate-100 mb-8">
              {editingSchedule ? "Editar Escala" : "Nova Escala"}
            </h2>

            <form
              onSubmit={handleSave}
              className="space-y-10 overflow-y-auto pr-4 custom-scrollbar max-h-[70vh]"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-6">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      <CalendarIcon size={12} /> Data *
                    </label>
                    <input
                      required
                      type="date"
                      className={`w-full bg-transparent border-b-2 py-3 outline-none transition-colors text-slate-800 dark:text-slate-100 font-bold ${dateError ? "border-red-500 focus:border-red-600" : "border-slate-200 dark:border-slate-800 focus:border-blue-800"}`}
                      value={formData.date}
                      onChange={(e) =>
                        setFormData({ ...formData, date: e.target.value })
                      }
                    />
                    {dateError && (
                      <p className="text-xs text-red-500 mt-2 font-medium">
                        {dateError}
                      </p>
                    )}
                  </div>

                  <div className="space-y-4">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      <MapPin size={12} /> Local de Escala *
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setFormData({ ...formData, locationType: "internal" })
                        }
                        className={`py-3 px-4 rounded-xl text-xs font-bold border-2 transition-all ${
                          formData.locationType === "internal"
                            ? "bg-blue-800 border-blue-800 text-white shadow-md"
                            : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-blue-100"
                        }`}
                      >
                        Interna (Igreja)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFormData({ ...formData, locationType: "external" })
                        }
                        className={`py-3 px-4 rounded-xl text-xs font-bold border-2 transition-all ${
                          formData.locationType === "external"
                            ? "bg-rose-800 border-rose-800 text-white shadow-md"
                            : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-rose-100"
                        }`}
                      >
                        Externa (Evento)
                      </button>
                    </div>
                  </div>

                  {formData.locationType === "external" && (
                    <div className="space-y-1 animate-[fadeIn_0.2s_ease-out]">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                        Nome do Local Externo *
                      </label>
                      <input
                        type="text"
                        required
                        className="w-full bg-transparent border-b-2 border-slate-200 dark:border-slate-800 py-3 outline-none focus:border-blue-800 transition-colors text-slate-800 dark:text-slate-100 font-bold"
                        placeholder="Ex: Praça Central, Ginásio, Casamento, etc."
                        value={formData.locationName}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            locationName: e.target.value,
                          })
                        }
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-6">
                  <div className="space-y-4">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      Igreja / Ministério *
                    </label>
                    <div className="flex flex-wrap gap-2">
                      {churches.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setFormData({ ...formData, churchId: c.id })
                          }
                          disabled={true}
                          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border-2 ${
                            formData.churchId === c.id
                              ? "bg-blue-800 border-blue-800 text-white shadow-lg"
                              : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-blue-200"
                          }`}
                        >
                          {c.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-4">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      Banda / Equipe *
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setFormData({ ...formData, bandId: "master" })
                        }
                        className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border-2 ${
                          formData.bandId === "master" || !formData.bandId
                            ? "bg-amber-600 border-amber-600 text-white shadow-lg"
                            : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-amber-200"
                        }`}
                      >
                        Ministério Principal
                      </button>
                      {bands.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() =>
                            setFormData({ ...formData, bandId: b.id })
                          }
                          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border-2 ${
                            formData.bandId === b.id
                              ? "bg-blue-800 border-blue-800 text-white shadow-lg"
                              : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-blue-200"
                          }`}
                        >
                          {b.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {worshipProfiles.length > 0 && (
                    <div className="space-y-4">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                        <Sliders size={12} /> Perfil do Culto / Escala *
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {worshipProfiles.map((p) => {
                          const isSelected = selectedProfileId === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={!canManageWorship}
                              onClick={() => handleProfileChangeAndLoadRoles(p.id)}
                              className={`px-4 py-2 border-2 rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center gap-1.5 ${
                                isSelected
                                  ? "bg-amber-600 border-amber-600 text-white shadow-lg shadow-amber-600/20"
                                  : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-amber-200"
                              } ${!canManageWorship ? "opacity-60 cursor-not-allowed" : "cursor-pointer"}`}
                            >
                              {p.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {formData.churchId && (
                    <div className="space-y-4">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                        Culto{" "}
                        {formData.locationType === "internal"
                          ? "*"
                          : "(Opcional)"}
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {formData.locationType === "external" &&
                          formData.serviceId && (
                            <button
                              type="button"
                              onClick={() =>
                                setFormData({ ...formData, serviceId: "" })
                              }
                              className="px-4 py-2 rounded-xl text-xs font-bold border-2 bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-700 hover:border-blue-200"
                            >
                              Limpar Culto
                            </button>
                          )}
                        {services
                          .filter(
                            (s) =>
                              s.churchId === formData.churchId &&
                              (s.status !== "inactive" || s.id === formData.serviceId)
                          )
                          .map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() =>
                                setFormData({ ...formData, serviceId: s.id })
                              }
                              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border-2 ${
                                formData.serviceId === s.id
                                  ? "bg-blue-800 border-blue-800 text-white shadow-lg"
                                  : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-blue-200"
                              }`}
                            >
                              {s.name}
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div
                className={`grid grid-cols-1 md:grid-cols-2 gap-12 transition-opacity ${!formData.date ? "opacity-40 pointer-events-none" : "opacity-100"}`}
              >
                <div className="space-y-6">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
                      Vocais
                    </h3>
                    {availabilityLoading && (
                      <div className="w-3 h-3 border-2 border-blue-800 border-t-transparent rounded-full animate-spin"></div>
                    )}
                  </div>
                  <div className="space-y-4">
                    {(() => {
                      const defaultVocals = [
                        { key: "mainMinister", label: "Ministro Principal" },
                        { key: "soprano", label: "Soprano" },
                        { key: "contralto", label: "Contralto" },
                        { key: "mezzoSoprano", label: "Mezzo" },
                        { key: "baritone", label: "Tenor / Baixo / Barítono" },
                      ];
                      const activeProfile = worshipProfiles.find(p => p.id === selectedProfileId) || worshipProfiles[0];
                      const activeProfileRoles = activeProfile?.roles || {};
                      
                      return defaultVocals.flatMap((role) => {
                        if (role.key !== "mainMinister") {
                          if (worshipScaleConfig && activeProfileRoles[role.key]?.enabled === false) return [];
                        }
                        
                        const roleCount = (worshipScaleConfig && activeProfileRoles[role.key]?.count) ? activeProfileRoles[role.key].count : 1;
                        
                        return Array.from({ length: roleCount }).map((_, idx) => {
                          const actualKey = idx === 0 ? role.key : `${role.key}_${idx + 1}`;
                          const label = roleCount > 1 ? `${role.label} ${idx + 1}` : role.label;
                          
                          const availableMembers = filterMembersForRole(
                            members,
                            role.key, // Base role for filtering logic
                            formData.churchId,
                          );
                          const selectedId = formData.roles[actualKey];

                          return (
                            <div key={actualKey} className="space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                {label}
                              </label>
                              <div className="flex flex-wrap gap-2">
                                {availableMembers.length === 0 ? (
                                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl text-[10px] text-slate-400 font-bold uppercase tracking-wider border border-dashed border-slate-200 dark:border-slate-800">
                                    Nenhum disponível
                                  </div>
                                ) : (
                                  availableMembers.map((m, mIdx) => {
                                    const isAvailable = teamAvailability.includes(m.uid);
                                    return (
                                      <button
                                        key={`vocal-${actualKey}-${m.uid}-${mIdx}`}
                                        type="button"
                                        onClick={() =>
                                          handleRoleChange(
                                            actualKey,
                                            selectedId === m.uid ? "" : m.uid,
                                          )
                                        }
                                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border-2 flex items-center gap-1.5 ${
                                          selectedId === m.uid
                                            ? "bg-blue-800 border-blue-800 text-white shadow-lg shadow-blue-800/20 active:scale-95"
                                            : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-blue-200 dark:hover:border-blue-900/30"
                                        }`}
                                      >
                                        <span>{m.name}</span>
                                        {m.vocalRange ? <span className="opacity-75 font-normal">({m.vocalRange})</span> : ""}
                                        <WorshipRoleBadges member={m} size="xs" />
                                        {isAvailable && (
                                          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" title="Disponível"></span>
                                        )}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          );
                        });
                      });
                    })()}
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
                      Banda
                    </h3>
                    {availabilityLoading && (
                      <div className="w-3 h-3 border-2 border-blue-800 border-t-transparent rounded-full animate-spin"></div>
                    )}
                  </div>
                  <div className="space-y-4">
                    {(() => {
                      const defaultInstruments = [
                        { key: "keyboardist", label: "Teclado" },
                        { key: "acousticGuitarist", label: "Violão / Violino" },
                        { key: "electricGuitarist", label: "Guitarra" },
                        { key: "bassist", label: "Baixo" },
                        { key: "drummer", label: "Bateria" },
                      ];
                      
                      const shownInstruments = [...defaultInstruments];
                      Object.entries(customRoleMetadata).forEach(([key, custom]) => {
                        if (!shownInstruments.some(r => r.key === key)) {
                          shownInstruments.push({ key, label: custom.label });
                        }
                      });

                      const activeProfile = worshipProfiles.find(p => p.id === selectedProfileId) || worshipProfiles[0];
                      const activeProfileRoles = activeProfile?.roles || {};

                      return shownInstruments.flatMap((role) => {
                        if (worshipScaleConfig) {
                          if (activeProfileRoles[role.key]?.enabled === false) return [];
                        } else {
                          if (!defaultInstruments.some(d => d.key === role.key)) return [];
                        }
                        
                        const roleCount = (worshipScaleConfig && activeProfileRoles[role.key]?.count) ? activeProfileRoles[role.key].count : 1;
                        
                        return Array.from({ length: roleCount }).map((_, idx) => {
                          const actualKey = idx === 0 ? role.key : `${role.key}_${idx + 1}`;
                          const label = roleCount > 1 ? `${role.label} ${idx + 1}` : role.label;
                          
                          const availableMembers = filterMembersForRole(
                            members,
                            role.key, // Base role key for actual filtering
                            formData.churchId,
                          );
                          const selectedId = formData.roles[actualKey];

                          return (
                            <div key={actualKey} className="space-y-2">
                              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                                {label}
                              </label>
                              <div className="flex flex-wrap gap-2">
                                {availableMembers.length === 0 ? (
                                  <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl text-[10px] text-slate-400 font-bold uppercase tracking-wider border border-dashed border-slate-200 dark:border-slate-800">
                                    Nenhum disponível
                                  </div>
                                ) : (
                                  availableMembers.map((m, mIdx) => {
                                    const isAvailable = teamAvailability.includes(m.uid);
                                    return (
                                      <button
                                        key={`inst-${actualKey}-${m.uid}-${mIdx}`}
                                        type="button"
                                        onClick={() =>
                                          handleRoleChange(
                                            actualKey,
                                            selectedId === m.uid ? "" : m.uid,
                                          )
                                        }
                                        className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border-2 flex items-center gap-1.5 ${
                                          selectedId === m.uid
                                            ? "bg-blue-800 border-blue-800 text-white shadow-lg shadow-blue-800/20 active:scale-95"
                                            : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-blue-200 dark:hover:border-blue-900/30"
                                        }`}
                                      >
                                        <span>{m.name}</span>
                                        <WorshipRoleBadges member={m} size="xs" />
                                        {isAvailable && (
                                          <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" title="Disponível"></span>
                                        )}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          );
                        });
                      });
                    })()}
                  </div>
                </div>

                {canManageMultimedia && (
                  <div className="space-y-6 md:col-span-2">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                      <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 uppercase tracking-widest">
                        Multimídia
                      </h3>
                      {availabilityLoading && (
                        <div className="w-3 h-3 border-2 border-blue-800 border-t-transparent rounded-full animate-spin"></div>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                      {[
                        { key: "audioTech", label: "Técnico de Áudio" },
                        { key: "projectionOperator", label: "Projeção (Letras)" },
                        { key: "mediaCreator", label: "Mídia / Câmeras" },
                        { key: "socialMediaManager", label: "Social Media" },
                      ].map((role) => {
                        const availableMembers = filterMembersForRole(
                          members,
                          role.key,
                          formData.churchId,
                        );
                        const selectedId =
                          formData.roles[role.key as keyof typeof formData.roles];

                        return (
                          <div key={role.key} className="space-y-2">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                              {role.label}
                            </label>
                            <div className="flex flex-wrap gap-2">
                              {availableMembers.length === 0 ? (
                                <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl text-[10px] text-slate-400 font-bold uppercase tracking-wider border border-dashed border-slate-200 dark:border-slate-800">
                                  Nenhum disponível
                                </div>
                              ) : (
                                availableMembers.map((m, mIdx) => {
                                  const isAvailable = teamAvailability.includes(m.uid);
                                  return (
                                    <button
                                      key={`tech-${role.key}-${m.uid}-${mIdx}`}
                                      type="button"
                                      onClick={() =>
                                        handleRoleChange(
                                          role.key as any,
                                          selectedId === m.uid ? "" : m.uid,
                                        )
                                      }
                                      className={`px-3 py-2 rounded-xl text-xs font-bold transition-all border-2 flex items-center gap-1.5 ${
                                        selectedId === m.uid
                                          ? "bg-amber-600 border-amber-600 text-white shadow-lg shadow-amber-600/20 active:scale-95"
                                          : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-amber-200 dark:hover:border-amber-900/30"
                                      }`}
                                    >
                                      {m.name}
                                      {isAvailable && (
                                        <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" title="Disponível"></span>
                                      )}
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  Observações Extras
                </label>
                <textarea
                  rows={2}
                  className="w-full bg-transparent border-b-2 border-slate-200 dark:border-slate-800 py-3 outline-none focus:border-blue-800 transition-colors text-slate-800 dark:text-slate-100 font-medium resize-none"
                  value={formData.notes}
                  onChange={(e) =>
                    setFormData({ ...formData, notes: e.target.value })
                  }
                  placeholder="Link da partitura, dinâmica do culto, etc."
                />
              </div>

              <div className="flex gap-4 pt-6">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 px-8 py-5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold rounded-[2rem] transition-all hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 px-8 py-5 bg-blue-800 hover:bg-blue-900 text-white font-bold rounded-[2rem] transition-all shadow-xl shadow-blue-800/20 flex items-center justify-center gap-2"
                >
                  <Bell className="w-5 h-5" />
                  {editingSchedule
                    ? "Salvar e Notificar"
                    : "Criar Escala e Notificar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Multimedia scale modal */}
      {isMultimediaModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-950 w-full max-w-4xl rounded-[3rem] shadow-2xl border border-slate-100 dark:border-slate-900 py-10 px-8 md:px-12 my-8 relative max-h-[90vh] overflow-y-auto scrollbar-thin">
            <button
              type="button"
              onClick={() => setIsMultimediaModalOpen(false)}
              className="absolute top-8 right-8 p-3 text-slate-400 hover:text-slate-600 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-2xl transition-all"
            >
              <X className="w-6 h-6" />
            </button>

            <div className="mb-10">
              <span className="text-[10px] font-black text-purple-600 dark:text-purple-400 uppercase tracking-[0.25em] block mb-2 font-mono">
                MINISTÉRIO DE MULTIMÍDIA
              </span>
              <h2 className="text-3xl font-display font-black text-slate-900 dark:text-slate-100 italic tracking-tight">
                {editingSchedule ? "Editar Escala de Multimídia" : "Nova Escala de Multimídia"}
              </h2>
              <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mt-1">
                Gere uma escala baseada nas funções e quantidades configuradas para a sua igreja.
              </p>
            </div>

            {multimediaDateError && (
              <div className="mb-6 p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 text-rose-700 dark:text-rose-400 rounded-2xl flex items-center gap-3 text-xs font-bold leading-relaxed shadow-sm">
                <ShieldAlert className="w-5 h-5 flex-shrink-0" />
                <span>{multimediaDateError}</span>
              </div>
            )}

            <form onSubmit={handleSaveMultimedia} className="space-y-8">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-6">
                  {/* Date Pick */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      Data da Escala *
                    </label>
                    <input
                      type="date"
                      required
                      className="w-full bg-transparent border-b-2 border-slate-200 dark:border-slate-800 py-3 outline-none focus:border-purple-800 transition-colors text-slate-800 dark:text-slate-100 font-bold"
                      value={multimediaDate}
                      onChange={(e) => setMultimediaDate(e.target.value)}
                    />
                  </div>

                  {/* Location Toggle */}
                  <div className="space-y-4">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                      Localização *
                    </label>
                    <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-inner">
                      <button
                        type="button"
                        onClick={() => setMultimediaLocationType("internal")}
                        className={`py-3 rounded-xl text-xs font-bold transition-all ${
                          multimediaLocationType === "internal"
                            ? "bg-white dark:bg-slate-800 text-purple-800 dark:text-purple-300 shadow-md scale-[1.02]"
                            : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                      >
                        Interno (Templo)
                      </button>
                      <button
                        type="button"
                        onClick={() => setMultimediaLocationType("external")}
                        className={`py-3 rounded-xl text-xs font-bold transition-all ${
                          multimediaLocationType === "external"
                            ? "bg-white dark:bg-slate-800 text-purple-800 dark:text-purple-300 shadow-md scale-[1.02]"
                            : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        }`}
                      >
                        Externo (Evento)
                      </button>
                    </div>
                  </div>

                  {/* External Location Input */}
                  {multimediaLocationType === "external" && (
                    <div className="space-y-2 animate-fadeIn">
                      <label className="text-[10px] font-black text-slate-400 dark:text-slate-600 uppercase tracking-widest">
                        Nome do Local Externo *
                      </label>
                      <input
                        type="text"
                        required
                        className="w-full bg-transparent border-b-2 border-slate-200 dark:border-slate-800 py-3 outline-none focus:border-purple-800 transition-colors text-slate-800 dark:text-slate-100 font-bold"
                        placeholder="Ex: Praça Central, Ginásio, Casamento, etc."
                        value={multimediaLocationName}
                        onChange={(e) => setMultimediaLocationName(e.target.value)}
                      />
                    </div>
                  )}

                  {/* Internal Culto Input */}
                  {multimediaLocationType === "internal" && userData?.churchId && (
                    <div className="space-y-4 animate-fadeIn">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                        Selecione o Culto *
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {services
                          .filter(
                            (s) =>
                              s.churchId === userData.churchId &&
                              (s.status !== "inactive" || s.id === multimediaServiceId)
                          )
                          .map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setMultimediaServiceId(s.id)}
                              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border-2 ${
                                multimediaServiceId === s.id
                                  ? "bg-purple-800 border-purple-800 text-white shadow-lg shadow-purple-800/20 animate-scale"
                                  : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-purple-200"
                              }`}
                            >
                              {s.name}
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-6">
                  {/* Scale Profile selection */}
                  {multimediaProfiles.length > 0 && (
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2 font-mono">
                        <Sliders className="w-3 h-3 text-purple-600" /> Perfil de Escala *
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {multimediaProfiles.map((p) => {
                          const isSelected = selectedMultimediaProfileId === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => handleSelectMultimediaProfile(p.id)}
                              className={`px-4 py-2.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                                isSelected
                                  ? "bg-purple-800 border-purple-800 text-white shadow-lg shadow-purple-800/25 scale-[1.02]"
                                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-purple-200 hover:bg-slate-50 dark:hover:bg-slate-900/50"
                              }`}
                            >
                              {p.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Extra Remarks info */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block font-mono">
                      Instruções para a Equipe
                    </label>
                    <textarea
                      rows={4}
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 outline-none focus:border-purple-800 transition-colors text-slate-800 dark:text-slate-100 font-medium resize-none shadow-inner"
                      placeholder="Orientações e detalhes específicos sobre a escala, gravação de lives, iluminação do palco, etc."
                      value={multimediaNotes}
                      onChange={(e) => setMultimediaNotes(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* SLOTS ALLOCATION */}
              <div
                className={`transition-opacity space-y-8 border-t border-slate-100 dark:border-slate-800 pt-8 ${
                  !multimediaDate ? "opacity-30 pointer-events-none" : "opacity-100"
                }`}
              >
                <div>
                  <h3 className="text-sm font-black text-slate-800 dark:text-slate-200 uppercase tracking-widest flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-purple-600" />
                    Alocação de Funções (Pessoas Necessárias)
                  </h3>
                  <p className="text-[10px] text-slate-400 font-medium mt-1">
                    Selecione os integrantes que irão operar em cada segmento da escala baseando-se no cronograma.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {getMultimediaRolesToDisplay().map((role) => {
                    const cfg = multimediaConfig[role.configKey];
                    if (!cfg || !cfg.enabled) return null;

                    const slotsCount = cfg.count || 1;
                    const slotsArr = Array.from({ length: slotsCount });
                    const candidates = getMultimediaCandidatesForRole(role.configKey);

                    return (
                      <div key={role.key} className="space-y-4 p-6 bg-slate-50 dark:bg-slate-900/50 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm">
                        <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-2 uppercase tracking-wide">
                          <role.icon className="w-4 h-4 text-purple-600" />
                          {role.title} ({slotsCount} vaga{slotsCount > 1 ? "s" : ""})
                        </h4>

                        <div className="space-y-4">
                          {slotsArr.map((_, idx) => {
                            const selectedUid = multimediaRolesForm[role.key]?.[idx] || "";
                            return (
                              <div key={`${role.key}-${idx}`} className="space-y-2">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block font-mono">
                                  VAGA #{idx + 1}
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                  {candidates.length === 0 ? (
                                    <span className="text-[10px] text-slate-400 italic">Nenhum membro disponível</span>
                                  ) : (
                                    candidates.map((cand, cIdx) => {
                                      const isSelected = selectedUid === cand.uid;
                                      const isAvailable = teamAvailability.includes(cand.uid);
                                      return (
                                        <button
                                          key={`multimedia-${role.key}-${idx}-${cand.uid}-${cIdx}`}
                                          type="button"
                                          onClick={() => handleSelectMultimediaMember(role.key, idx, cand.uid)}
                                          className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border-2 flex items-center gap-1.5 ${
                                            isSelected
                                              ? "bg-purple-800 border-purple-800 text-white shadow-lg shadow-purple-800/25 scale-95"
                                              : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-purple-200 dark:hover:border-purple-900/40"
                                          }`}
                                        >
                                          {cand.name ? cand.name.split(" ")[0] : "Anon"}
                                          {isAvailable && (
                                            <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" title="Disponível"></span>
                                          )}
                                        </button>
                                      );
                                    })
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Footer Save / Cancel buttons */}
              <div className="flex gap-4 pt-8 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsMultimediaModalOpen(false)}
                  className="flex-1 px-8 py-5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold rounded-[2rem] transition-all hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 px-8 py-5 bg-purple-800 hover:bg-purple-900 text-white font-bold rounded-[2rem] transition-all shadow-xl shadow-purple-800/20 flex items-center justify-center gap-2"
                >
                  <Bell className="w-5 h-5" />
                  {editingSchedule ? "Salvar Escala Multimídia" : "Criar Escala Multimídia"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dance scale modal */}
      {isDanceModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-slate-950 w-full max-w-4xl rounded-[3rem] shadow-2xl border border-slate-100 dark:border-slate-900 py-10 px-8 md:px-12 my-8 relative max-h-[90vh] overflow-y-auto scrollbar-thin">
            <button
              type="button"
              onClick={() => setIsDanceModalOpen(false)}
              className="absolute top-8 right-8 p-3 text-slate-400 hover:text-slate-600 hover:bg-slate-50 dark:hover:bg-slate-900/50 rounded-2xl transition-all cursor-pointer"
            >
              <X className="w-6 h-6" />
            </button>

            <div className="mb-10">
              <span className="text-[10px] font-black text-rose-600 dark:text-rose-400 uppercase tracking-[0.25em] block mb-2 font-mono flex items-center gap-1.5">
                <BallerinaIcon className="w-3.5 h-3.5 inline-block text-rose-500" />
                MINISTÉRIO DE DANÇA
              </span>
              <h2 className="text-3xl font-display font-black text-slate-900 dark:text-slate-100 italic tracking-tight">
                {editingSchedule ? "Editar Escala de Dança" : "Nova Escala de Dança"}
              </h2>
              <p className="text-slate-500 dark:text-slate-400 text-sm font-medium mt-1">
                Gere uma escala baseada nas funções, coreografia, figurino e integrantes de dança da sua igreja.
              </p>
            </div>

            {danceDateError && (
              <div className="mb-6 p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 text-rose-700 dark:text-rose-400 rounded-2xl flex items-center gap-3 text-xs font-bold leading-relaxed shadow-sm">
                <ShieldAlert className="w-5 h-5 flex-shrink-0" />
                <span>{danceDateError}</span>
              </div>
            )}

            <form onSubmit={handleSaveDance} className="space-y-8">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-6">
                  {/* Date Pick */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                      <CalendarIcon size={12} /> Data da Escala *
                    </label>
                    <input
                      type="date"
                      required
                      className="w-full bg-transparent border-b-2 border-slate-200 dark:border-slate-800 py-3 outline-none focus:border-rose-600 transition-colors text-slate-800 dark:text-slate-100 font-bold"
                      value={danceDate}
                      onChange={(e) => setDanceDate(e.target.value)}
                    />
                  </div>

                  {/* Location Toggle */}
                  <div className="space-y-4">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
                      Localização *
                    </label>
                    <div className="grid grid-cols-2 gap-3 bg-slate-50 dark:bg-slate-900 p-1.5 rounded-2xl border border-slate-100 dark:border-slate-800 shadow-inner">
                      <button
                        type="button"
                        onClick={() => setDanceLocationType("internal")}
                        className={`py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 ${
                          danceLocationType === "internal"
                            ? "bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 shadow-md scale-[1.02]"
                            : "text-slate-400 hover:text-slate-600"
                        }`}
                      >
                        <Building2 className="w-4 h-4" />
                        Culto Interno
                      </button>
                      <button
                        type="button"
                        onClick={() => setDanceLocationType("external")}
                        className={`py-3 px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center justify-center gap-2 ${
                          danceLocationType === "external"
                            ? "bg-white dark:bg-slate-800 text-rose-600 dark:text-rose-400 shadow-md scale-[1.02]"
                            : "text-slate-400 hover:text-slate-600"
                        }`}
                      >
                        <Globe className="w-4 h-4" />
                        Apresentação Externa
                      </button>
                    </div>
                  </div>

                  {/* Conditional Service or External Input */}
                  {danceLocationType === "internal" && userData?.churchId && (
                    <div className="space-y-4 animate-fadeIn">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                        <Clock size={12} /> Selecione o Culto *
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {services
                          .filter(
                            (s) =>
                              s.churchId === userData.churchId &&
                              (s.status !== "inactive" || s.id === danceServiceId)
                          )
                          .map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => handleSelectDanceService(s.id)}
                              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border-2 cursor-pointer ${
                                danceServiceId === s.id
                                  ? "bg-rose-600 border-rose-600 text-white shadow-lg shadow-rose-600/20"
                                  : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-rose-200"
                              }`}
                            >
                              {s.name} ({s.dayOfWeek})
                            </button>
                          ))}
                      </div>
                    </div>
                  )}

                  {danceLocationType === "external" && (
                    <div className="space-y-2 animate-fadeIn">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                        <MapPin size={12} /> Nome do Local / Evento Externo *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Congresso de Jovens - Igreja Central"
                        className="w-full bg-transparent border-b-2 border-slate-200 dark:border-slate-800 py-3 outline-none focus:border-rose-600 transition-colors text-slate-800 dark:text-slate-100 font-bold"
                        value={danceLocationName}
                        onChange={(e) => setDanceLocationName(e.target.value)}
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-5">
                  {/* Profile Selection if available */}
                  {danceProfiles.length > 1 && (
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block font-mono">
                        Modelo de Escala (Perfil)
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {danceProfiles.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleSelectDanceProfile(p.id)}
                            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border ${
                              selectedDanceProfileId === p.id
                                ? "bg-rose-600 text-white border-rose-600 shadow-md"
                                : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400"
                            }`}
                          >
                            {p.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Coreografia / Música */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5 font-mono">
                      <Sparkles size={12} className="text-rose-500" /> Coreografia / Música da Apresentação
                    </label>
                    <input
                      type="text"
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 outline-none focus:border-rose-600 transition-colors text-slate-800 dark:text-slate-100 font-medium"
                      placeholder="Ex: Leão da Tribo, Ruja o Leão, Vestes de Louvor..."
                      value={danceChoreography}
                      onChange={(e) => setDanceChoreography(e.target.value)}
                    />
                  </div>

                  {/* Figurino */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5 font-mono">
                      <Tag size={12} className="text-amber-500" /> Figurino & Vestimenta
                    </label>
                    <input
                      type="text"
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 outline-none focus:border-rose-600 transition-colors text-slate-800 dark:text-slate-100 font-medium"
                      placeholder="Ex: Túnica Branca com lenço dourado, cabelo preso..."
                      value={danceCostume}
                      onChange={(e) => setDanceCostume(e.target.value)}
                    />
                  </div>

                  {/* Extra Remarks info */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block font-mono">
                      Orientações & Observações para a Equipe
                    </label>
                    <textarea
                      rows={3}
                      className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 outline-none focus:border-rose-600 transition-colors text-slate-800 dark:text-slate-100 font-medium resize-none shadow-inner text-xs"
                      placeholder="Orientações de aquecimento, horário de chegada no camarim/sala de oração, detalhes técnicos..."
                      value={danceNotes}
                      onChange={(e) => setDanceNotes(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {/* SLOTS ALLOCATION */}
              <div
                className={`transition-opacity space-y-6 border-t border-slate-100 dark:border-slate-800 pt-8 ${
                  !danceDate ? "opacity-30 pointer-events-none" : "opacity-100"
                }`}
              >
                {/* Header Toolbar */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-slate-50 dark:bg-slate-900/60 p-5 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <BallerinaIcon className="w-5 h-5 text-rose-600" />
                      <h3 className="text-sm font-black text-slate-800 dark:text-slate-200 uppercase tracking-widest">
                        Alocação de Integrantes do Ministério de Dança
                      </h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pt-0.5">
                      {selectedDanceProfileId && (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 rounded-lg border border-rose-200/60 dark:border-rose-900/50">
                          Perfil: {danceProfiles.find((p) => p.id === selectedDanceProfileId)?.name || "Padrão"}
                        </span>
                      )}
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                        <span>Vagas:</span>
                        <span className="font-mono text-slate-800 dark:text-slate-200">
                          {totalDanceFilledSlots} / {totalDanceConfiguredSlots}
                        </span>
                        <div className="w-24 h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden inline-block align-middle">
                          <div
                            className="h-full bg-rose-600 transition-all rounded-full"
                            style={{
                              width: `${
                                totalDanceConfiguredSlots > 0
                                  ? Math.min(100, Math.round((totalDanceFilledSlots / totalDanceConfiguredSlots) * 100))
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAutoAllocateDance}
                      className="px-3.5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-rose-600/20 flex items-center gap-1.5 cursor-pointer active:scale-95"
                      title="Preenche as vagas automaticamente respeitando disponibilidade na data e perfil"
                    >
                      <Sparkles className="w-4 h-4" />
                      Alocar Automaticamente
                    </button>

                    <button
                      type="button"
                      onClick={handleClearDanceSlots}
                      className="px-3 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
                      title="Desmarca todas as vagas alocadas"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Limpar Vagas
                    </button>

                    {userData?.churchId && (
                      <Link
                        href={`/dashboard/churches/${userData.churchId}/ministries/dance/scale-config`}
                        target="_blank"
                        className="px-3 py-2.5 border border-slate-200 dark:border-slate-800 hover:border-rose-400 text-slate-600 dark:text-slate-400 hover:text-rose-600 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 bg-white dark:bg-slate-900"
                        title="Abrir configurações de perfis, funções e vagas de dança"
                      >
                        <Sliders className="w-3.5 h-3.5 text-rose-500" />
                        Configurar Escala
                        <ExternalLink className="w-3 h-3 opacity-60" />
                      </Link>
                    )}
                  </div>
                </div>

                {/* Visual Feedback Banner */}
                {danceActionFeedback && (
                  <div
                    className={cn(
                      "p-3.5 rounded-2xl flex items-center justify-between gap-3 text-xs font-bold shadow-sm transition-all animate-fadeIn",
                      danceActionFeedback.type === "success" &&
                        "bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/40 text-emerald-800 dark:text-emerald-300",
                      danceActionFeedback.type === "info" &&
                        "bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/40 text-blue-800 dark:text-blue-300",
                      danceActionFeedback.type === "warning" &&
                        "bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 text-amber-800 dark:text-amber-300"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      {danceActionFeedback.type === "success" && <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-600" />}
                      {danceActionFeedback.type === "info" && <Info className="w-4 h-4 flex-shrink-0 text-blue-600" />}
                      {danceActionFeedback.type === "warning" && <AlertTriangle className="w-4 h-4 flex-shrink-0 text-amber-600" />}
                      <span>{danceActionFeedback.message}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDanceActionFeedback(null)}
                      className="p-1 hover:bg-black/5 dark:hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Roles Grid */}
                {getDanceRolesToDisplay().length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 dark:bg-slate-900/50 rounded-3xl border border-dashed border-slate-200 dark:border-slate-800 space-y-3">
                    <BallerinaIcon className="w-10 h-10 text-rose-400 mx-auto opacity-60" />
                    <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                      Nenhuma vaga ou função ativa configurada neste perfil de dança.
                    </p>
                    {userData?.churchId && (
                      <Link
                        href={`/dashboard/churches/${userData.churchId}/ministries/dance/scale-config`}
                        target="_blank"
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold shadow-md hover:bg-rose-700 transition-colors"
                      >
                        <Sliders className="w-3.5 h-3.5" />
                        Configurar Funções e Vagas de Dança
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {getDanceRolesToDisplay().map((role) => {
                    const cfg = danceConfig[role.configKey];
                    if (!cfg || !cfg.enabled) return null;

                    const slotsCount = cfg.count || 1;
                    const slotsArr = Array.from({ length: slotsCount });
                    const candidates = getDanceCandidatesForRole(role.configKey);

                    return (
                      <div
                        key={role.key}
                        className="space-y-5 p-6 bg-slate-50 dark:bg-slate-900/50 rounded-3xl border border-slate-100 dark:border-slate-800 shadow-sm"
                      >
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-2 uppercase tracking-wide">
                            <role.icon className="w-4 h-4 text-rose-600" />
                            {role.title}
                          </h4>
                          <span className="text-[10px] font-bold px-2 py-0.5 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-md border border-rose-200/50">
                            {slotsCount} vaga{slotsCount > 1 ? "s" : ""}
                          </span>
                        </div>

                        <div className="space-y-5">
                          {slotsArr.map((_, idx) => {
                            const selectedUid = danceRolesForm[role.key]?.[idx] || "";
                            const selectedMember = members.find((m) => m.uid === selectedUid);

                            // Sort candidates: selected first, then available, then qualified
                            const sortedCandidates = [...candidates].sort((a, b) => {
                              const aSelected = selectedUid === a.uid ? 1 : 0;
                              const bSelected = selectedUid === b.uid ? 1 : 0;
                              if (aSelected !== bSelected) return bSelected - aSelected;

                              const aAvail = teamAvailability.includes(a.uid) ? 1 : 0;
                              const bAvail = teamAvailability.includes(b.uid) ? 1 : 0;
                              if (aAvail !== bAvail) return bAvail - aAvail;

                              const aQual = isDanceMemberQualifiedForRole(a, role.configKey) ? 1 : 0;
                              const bQual = isDanceMemberQualifiedForRole(b, role.configKey) ? 1 : 0;
                              if (aQual !== bQual) return bQual - aQual;

                              return (a.name || "").localeCompare(b.name || "");
                            });

                            return (
                              <div
                                key={`${role.key}-${idx}`}
                                className="space-y-2.5 p-4 bg-white dark:bg-slate-950/50 rounded-2xl border border-slate-200/70 dark:border-slate-800/80 shadow-xs"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block font-mono">
                                    VAGA #{idx + 1}
                                  </span>
                                  {selectedMember && (
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3" /> Preenchida
                                    </span>
                                  )}
                                </div>

                                {/* Assigned Member Card */}
                                {selectedMember ? (
                                  <div className="flex items-center justify-between p-2.5 bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50 rounded-2xl shadow-sm">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="w-8 h-8 rounded-full bg-rose-600 text-white font-black text-xs flex items-center justify-center flex-shrink-0 shadow-sm overflow-hidden">
                                        {selectedMember.photoURL || selectedMember.avatarUrl ? (
                                          <img
                                            src={selectedMember.photoURL || selectedMember.avatarUrl}
                                            alt={selectedMember.name}
                                            className="w-full h-full object-cover"
                                          />
                                        ) : (
                                          (selectedMember.name || "D").substring(0, 2).toUpperCase()
                                        )}
                                      </div>
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                          <span className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                                            {selectedMember.name}
                                          </span>
                                          {teamAvailability.includes(selectedMember.uid) && (
                                            <span
                                              className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse flex-shrink-0"
                                              title="Disponível nesta data"
                                            />
                                          )}
                                        </div>
                                        <span className="text-[10px] text-rose-600 dark:text-rose-400 font-semibold block truncate">
                                          {selectedMember.role || "Integrante de Dança"}
                                        </span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleClearDanceSlot(role.key, idx)}
                                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-900/40 rounded-xl transition-all cursor-pointer"
                                      title="Desalocar desta vaga"
                                    >
                                      <X className="w-4 h-4" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="p-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl text-center">
                                    <span className="text-[11px] text-slate-400 italic">
                                      Vaga aberta — selecione um integrante abaixo:
                                    </span>
                                  </div>
                                )}

                                {/* Candidates Pills */}
                                <div className="space-y-1">
                                  <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider block">
                                    {selectedMember ? "Trocar por outro integrante:" : "Candidatos disponíveis:"}
                                  </span>
                                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
                                    {sortedCandidates.length === 0 ? (
                                      <span className="text-[10px] text-slate-400 italic">
                                        Nenhum integrante encontrado no ministério de dança.
                                      </span>
                                    ) : (
                                      sortedCandidates.map((cand, cIdx) => {
                                        const isSelected = selectedUid === cand.uid;
                                        const isAvailable = teamAvailability.includes(cand.uid);
                                        const isQualified = isDanceMemberQualifiedForRole(cand, role.configKey);
                                        const allocatedInfo = getMemberAllocatedSlot(cand.uid);
                                        const isAssignedElsewhere =
                                          allocatedInfo !== null &&
                                          (allocatedInfo.roleKey !== role.key || allocatedInfo.index !== idx);

                                        return (
                                          <button
                                            key={`dance-${role.key}-${idx}-${cand.uid}-${cIdx}`}
                                            type="button"
                                            onClick={() => handleSelectDanceMember(role.key, idx, cand.uid)}
                                            className={cn(
                                              "px-2.5 py-1.5 rounded-xl text-xs font-bold transition-all border flex items-center gap-1.5 cursor-pointer",
                                              isSelected
                                                ? "bg-rose-600 border-rose-600 text-white shadow-md shadow-rose-600/25 scale-95"
                                                : isAssignedElsewhere
                                                ? "bg-slate-50 dark:bg-slate-900/70 border-dashed border-amber-300 dark:border-amber-700/60 text-slate-500 hover:border-rose-400 hover:text-slate-800"
                                                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-rose-300 dark:hover:border-rose-800"
                                            )}
                                            title={
                                              isAssignedElsewhere
                                                ? `Já alocado(a) em ${allocatedInfo.roleTitle} (Vaga #${allocatedInfo.index + 1}). Clique para mover para cá.`
                                                : isQualified
                                                ? "Qualificado(a) para esta função"
                                                : undefined
                                            }
                                          >
                                            <span>{cand.name ? cand.name.split(" ")[0] : "Anon"}</span>

                                            {isAssignedElsewhere && (
                                              <span className="text-[9px] px-1 py-0.2 bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 rounded font-normal">
                                                (Em {allocatedInfo.roleTitle.split(" ")[0]})
                                              </span>
                                            )}

                                            {isQualified && !isSelected && (
                                              <span title="Qualificado(a) para esta função" className="inline-flex">
                                                <Sparkles className="w-2.5 h-2.5 text-amber-500 flex-shrink-0" />
                                              </span>
                                            )}

                                            {isAvailable && (
                                              <span
                                                className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse flex-shrink-0"
                                                title="Disponível na data"
                                              />
                                            )}
                                          </button>
                                        );
                                      })
                                    )}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
                )}
              </div>

              {/* Footer Save / Cancel buttons */}
              <div className="flex gap-4 pt-8 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsDanceModalOpen(false)}
                  className="flex-1 px-8 py-5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold rounded-[2rem] transition-all hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="flex-1 px-8 py-5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-[2rem] transition-all shadow-xl shadow-rose-600/20 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Bell className="w-5 h-5" />
                  {editingSchedule ? "Salvar Escala de Dança" : "Criar Escala de Dança"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Playlist and Rehearsal Config Modal */}
      {isPlaylistModalOpen && playlistSchedule && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6 transition-all animate-fadeIn">
          {/* Backdrop */}
          <div
            onClick={() => {
              setIsPlaylistModalOpen(false);
              setPlaylistError(null);
            }}
            className="absolute inset-0 bg-slate-950/60 dark:bg-slate-950/80 backdrop-blur-md transition-opacity"
          />

          {/* Modal Content container */}
          <div className="relative w-full max-w-2xl bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 shadow-2xl p-6 sm:p-10 flex flex-col max-h-[90vh]">
            
            {/* Header */}
            <div className="flex justify-between items-start gap-4 pb-6 border-b border-slate-100 dark:border-slate-800 mb-6">
              <div>
                <span className="px-3 py-1 bg-indigo-50 dark:bg-indigo-950/20 text-indigo-800 dark:text-indigo-300 rounded-full text-[10px] font-black uppercase tracking-wider border border-indigo-100 dark:border-indigo-900/40">
                  Espaço do Ministro Principal
                </span>
                <h3 className="text-2xl font-display font-black text-slate-900 dark:text-slate-100 italic tracking-tight mt-2">
                  Gerenciar Playlist & Ensaio
                </h3>
                <p className="text-slate-400 dark:text-slate-500 text-xs font-semibold mt-1">
                  Configure o ensaio e monte a playlist com o seu repertório pessoal para estudo dos músicos.
                </p>
              </div>
              <button
                onClick={() => {
                  setIsPlaylistModalOpen(false);
                  setPlaylistError(null);
                }}
                className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-all rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleSavePlaylist} className="flex-1 overflow-y-auto pr-2 custom-scrollbar space-y-6">
              {playlistError && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-300"
                >
                  {playlistError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Rehearsal Date */}
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <CalendarIcon className="w-3.5 h-3.5" /> Data do Ensaio *
                  </label>
                  <input
                    type="date"
                    required
                    className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-100 dark:border-slate-800 rounded-xl px-4 py-3 outline-none text-sm font-bold text-slate-800 dark:text-slate-100 focus:border-indigo-600 dark:focus:border-indigo-500 transition-all shadow-inner"
                    value={rehearsalDate}
                    onChange={(e) => setRehearsalDate(e.target.value)}
                  />
                </div>

                {/* Rehearsal Time */}
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Horário do Ensaio *
                  </label>
                  <input
                    type="time"
                    required
                    className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-100 dark:border-slate-800 rounded-xl px-4 py-3 outline-none text-sm font-bold text-slate-800 dark:text-slate-100 focus:border-indigo-600 dark:focus:border-indigo-500 transition-all shadow-inner"
                    value={rehearsalTime}
                    onChange={(e) => setRehearsalTime(e.target.value)}
                  />
                </div>
              </div>

              {/* Playlist songs selection from personal Repertoire */}
              <div className="space-y-3 pt-2">
                <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5" /> Repertório Pessoal (Selecione as músicas)
                  </label>
                  <span className="text-[10px] font-extrabold text-indigo-600 dark:text-indigo-400 uppercase">
                    {selectedPlaylistSongs.length} selecionada(s)
                  </span>
                </div>

                {/* Search Term Input */}
                <div className="relative">
                  <input
                    type="text"
                    placeholder="Filtrar por título, artista..."
                    className="w-full bg-slate-50 dark:bg-slate-850 border border-slate-100 dark:border-slate-800 rounded-xl pl-9 pr-4 py-2.5 outline-none text-xs font-bold text-slate-700 dark:text-slate-300 focus:border-indigo-600 transition-all"
                    value={playlistSearchTerm}
                    onChange={(e) => setPlaylistSearchTerm(e.target.value)}
                  />
                  <Search className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                </div>

                {/* List container */}
                <div className="border border-slate-100 dark:border-slate-800 rounded-2xl p-4 bg-slate-50/50 dark:bg-slate-950/20 max-h-56 overflow-y-auto custom-scrollbar space-y-2">
                  {personalSongs.length === 0 ? (
                    <div className="py-6 text-center space-y-1">
                      <p className="text-xs font-extrabold text-slate-500 dark:text-slate-400">Sem músicas no repertório</p>
                      <p className="text-[10px] text-slate-400">
                        Por favor, acesse a guia &quot;Músicas&quot; ou Repertório para cadastrar suas músicas pessoais primeiro.
                      </p>
                    </div>
                  ) : (
                    (() => {
                      const filtered = personalSongs.filter(
                        (s) =>
                          s.title.toLowerCase().includes(playlistSearchTerm.toLowerCase()) ||
                          s.artist.toLowerCase().includes(playlistSearchTerm.toLowerCase())
                      );

                      if (filtered.length === 0) {
                        return <p className="text-xs text-slate-400 text-center py-4">Nenhuma música pessoal encontrada.</p>;
                      }

                      return filtered.map((song) => {
                        const isSelected = selectedPlaylistSongs.includes(song.id);
                        return (
                          <div
                            key={song.id}
                            onClick={() => {
                              if (isSelected) {
                                setSelectedPlaylistSongs(selectedPlaylistSongs.filter((id) => id !== song.id));
                              } else {
                                setSelectedPlaylistSongs([...selectedPlaylistSongs, song.id]);
                              }
                            }}
                            className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer select-none transition-all active:scale-[0.99] ${
                              isSelected
                                ? "bg-indigo-50/70 border-indigo-200 dark:bg-indigo-950/20 dark:border-indigo-900/40 text-indigo-900 dark:text-indigo-300 font-extrabold"
                                : "bg-white dark:bg-slate-900 border-slate-100 dark:border-slate-800/80 hover:border-slate-200 dark:hover:border-slate-700"
                            }`}
                          >
                            <div className="space-y-0.5 truncate max-w-[80%]">
                              <p className="text-xs font-bold leading-tight truncate">{song.title}</p>
                              {song.artist && <p className="text-[10px] text-slate-400 dark:text-slate-500 truncate">{song.artist}</p>}
                            </div>
                            <div
                              className={`w-4 h-4 rounded-full border flex items-center justify-center transition-all ${
                                isSelected ? "bg-indigo-600 border-indigo-600" : "border-slate-300 dark:border-slate-755"
                              }`}
                            >
                              {isSelected && <CheckCircle2 className="w-3.5 h-3.5 text-white" />}
                            </div>
                          </div>
                        );
                      });
                    })()
                  )}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsPlaylistModalOpen(false)}
                  className="flex-1 px-6 py-3.5 bg-slate-50 dark:bg-slate-850 hover:bg-slate-100 text-slate-600 dark:text-slate-400 font-extrabold text-xs rounded-xl border border-slate-150 dark:border-slate-850 transition-all"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPlaylist}
                  className="flex-1 px-6 py-3.5 bg-indigo-600 hover:bg-indigo-700 dark:bg-indigo-700 dark:hover:bg-indigo-600 text-white font-extrabold text-xs rounded-xl shadow-lg transition-all flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {savingPlaylist ? "Salvando..." : "Salvar Configuração"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para dias com Múltiplas Escalas */}
      {dayMultipleSchedulesModal && (
        <div
          onClick={() => setDayMultipleSchedulesModal(null)}
          className="fixed inset-0 z-[110] bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-8 max-w-lg w-full shadow-2xl space-y-6 relative"
          >
            <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                  <CalendarIcon className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  Escalas do Dia {new Date(`${dayMultipleSchedulesModal.dateStr}T12:00:00`).toLocaleDateString("pt-BR")}
                </h3>
                <p className="text-xs text-slate-400 font-medium">
                  {dayMultipleSchedulesModal.schedules.length} escalas encontradas. Selecione para ver os detalhes:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDayMultipleSchedulesModal(null)}
                className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-all cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
              {dayMultipleSchedulesModal.schedules.map((schedule, sIdx) => {
                const serviceName = schedule.serviceId
                  ? services.find((s) => s.id === schedule.serviceId)?.name
                  : null;
                const churchName =
                  churches.find((c) => c.id === schedule.churchId)?.name || "Igreja";
                const isMultimedia = activeTab === "multimedia";
                const isDance = activeTab === "dance";

                return (
                  <div
                    key={schedule.id || sIdx}
                    onClick={() => {
                      setSelectedScheduleForView(schedule);
                      setDayMultipleSchedulesModal(null);
                    }}
                    className="p-5 bg-slate-50 hover:bg-rose-50/80 dark:bg-slate-800/60 dark:hover:bg-rose-950/40 border border-slate-200/80 hover:border-rose-200 dark:border-slate-700/80 dark:hover:border-rose-800 rounded-2xl transition-all cursor-pointer group flex items-center justify-between shadow-xs hover:shadow-md"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider ${
                            isDance
                              ? "bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300"
                              : isMultimedia
                              ? "bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300"
                              : "bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300"
                          }`}
                        >
                          {isDance ? "Dança" : isMultimedia ? "Multimídia" : "Louvor"}
                        </span>
                        <h4 className="font-bold text-slate-800 dark:text-slate-100 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
                          {serviceName || `Culto #${sIdx + 1}`}
                        </h4>
                        <ScheduleConflictBadge
                          summary={scheduleConflictsMap.get(schedule.id)}
                          size="sm"
                          variant="badge"
                        />
                      </div>
                      <p className="text-xs text-slate-400 font-medium">
                        {churchName} • {schedule.locationType === "external" ? `Externo: ${schedule.locationName || "Local"}` : "Interno"}
                      </p>
                    </div>

                    <span className="text-xs font-black text-rose-600 dark:text-rose-400 uppercase tracking-wider group-hover:translate-x-1 transition-transform">
                      Ver Informações →
                    </span>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setDayMultipleSchedulesModal(null)}
              className="w-full py-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Modal para dias sem Escala */}
      {dayEmptyModal && (
        <div
          onClick={() => setDayEmptyModal(null)}
          className="fixed inset-0 z-[110] bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-200 dark:border-slate-800 p-8 max-w-md w-full shadow-2xl space-y-6 text-center"
          >
            <div className="w-16 h-16 mx-auto rounded-3xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
              <CalendarIcon className="w-8 h-8 text-slate-400" />
            </div>

            <div className="space-y-2">
              <h3 className="text-xl font-bold text-slate-800 dark:text-slate-100">
                Dia {new Date(`${dayEmptyModal.dateStr}T12:00:00`).toLocaleDateString("pt-BR")}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nenhuma escala agendada para este dia.
              </p>
            </div>

            <div className="flex flex-col gap-2 pt-2">
              {activeTab === "worship" && canManageWorship && (
                <button
                  type="button"
                  onClick={() => {
                    const targetDate = dayEmptyModal.dateStr;
                    setDayEmptyModal(null);
                    setEditingSchedule(null);
                    setSelectedProfileId("padrao");
                    setFormData({
                      date: targetDate,
                      churchId: userData?.churchId || "",
                      bandId: "master",
                      serviceId: "",
                      songs: [],
                      roles: {
                        mainMinister: "",
                        drummer: "",
                        bassist: "",
                        keyboardist: "",
                        acousticGuitarist: "",
                        electricGuitarist: "",
                        baritone: "",
                        contralto: "",
                        soprano: "",
                        mezzoSoprano: "",
                        audioTech: "",
                        projectionOperator: "",
                        mediaCreator: "",
                        socialMediaManager: "",
                      },
                      notes: "",
                      locationType: "internal",
                      locationName: "",
                    });
                    setIsModalOpen(true);
                  }}
                  className="w-full py-3.5 bg-blue-800 hover:bg-blue-900 text-white font-bold text-xs rounded-xl transition-all shadow-md shadow-blue-800/20 active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Criar Escala de Louvor
                </button>
              )}

              {activeTab === "multimedia" && canManageMultimedia && (
                <button
                  type="button"
                  onClick={() => {
                    const targetDate = dayEmptyModal.dateStr;
                    setDayEmptyModal(null);
                    handleOpenMultimediaModal(null);
                    setMultimediaDate(targetDate);
                  }}
                  className="w-full py-3.5 bg-purple-800 hover:bg-purple-900 text-white font-bold text-xs rounded-xl transition-all shadow-md shadow-purple-800/20 active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Criar Escala de Multimídia
                </button>
              )}

              {activeTab === "dance" && canManageDance && (
                <button
                  type="button"
                  onClick={() => {
                    const targetDate = dayEmptyModal.dateStr;
                    setDayEmptyModal(null);
                    handleOpenDanceModal(null);
                    setDanceDate(targetDate);
                  }}
                  className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl transition-all shadow-md shadow-rose-600/20 active:scale-95 cursor-pointer flex items-center justify-center gap-2"
                >
                  <Plus className="w-4 h-4" />
                  Criar Escala de Dança
                </button>
              )}

              <button
                type="button"
                onClick={() => setDayEmptyModal(null)}
                className="w-full py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl transition-all cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal com todas as informações da música e quem adicionou */}
      {viewingSongDetails && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 sm:p-6 transition-all animate-fadeIn">
          {/* Backdrop */}
          <div
            onClick={() => setViewingSongDetails(null)}
            className="absolute inset-0 bg-slate-950/70 backdrop-blur-md transition-opacity"
          />

          {/* Modal Container */}
          <div className="relative w-full max-w-3xl bg-white dark:bg-slate-900 rounded-[2.5rem] border border-slate-100 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col z-10">
            {/* Header com Gradiente */}
            <div className="p-6 sm:p-8 bg-gradient-to-br from-indigo-700 via-indigo-800 to-blue-900 text-white relative">
              <button
                type="button"
                onClick={() => setViewingSongDetails(null)}
                className="absolute top-6 right-6 p-2 text-white/70 hover:text-white hover:bg-white/10 rounded-full transition-all cursor-pointer"
                title="Fechar"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center shrink-0 border border-white/20">
                  <Music className="w-7 h-7 text-white" />
                </div>
                <div className="space-y-1 min-w-0">
                  <span className="px-3 py-0.5 bg-white/20 text-white text-[10px] font-black uppercase tracking-wider rounded-full backdrop-blur-sm">
                    Informações da Música
                  </span>
                  <h3 className="text-2xl sm:text-3xl font-display font-black tracking-tight text-white truncate">
                    {viewingSongDetails.title}
                  </h3>
                  <p className="text-indigo-200 text-sm font-semibold truncate">
                    {viewingSongDetails.artist || "Artista não informado"}
                  </p>
                </div>
              </div>

              {/* Informações rápidas em destaque: TOM e QUEM ADICIONOU */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
                {/* TOM */}
                <div className="bg-white/10 backdrop-blur-md px-4 py-3 rounded-2xl border border-white/10">
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-200 block">
                    Tom da Música
                  </span>
                  <p className="text-xl font-black text-white mt-0.5">
                    {viewingSongDetails.key || "Não definido"}
                  </p>
                </div>

                {/* QUEM ADICIONOU A MÚSICA */}
                <div className="bg-white/10 backdrop-blur-md px-4 py-3 rounded-2xl border border-white/10 col-span-1 sm:col-span-2">
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-200 block flex items-center gap-1">
                    <UserIcon className="w-3 h-3" /> Adicionada por
                  </span>
                  <p className="text-sm font-black text-white mt-0.5 truncate">
                    {getSongAddedByInfo(viewingSongDetails).name}
                  </p>
                  <p className="text-[10px] text-indigo-200 font-medium truncate">
                    {getSongAddedByInfo(viewingSongDetails).role}
                  </p>
                </div>

                {/* BPM / COMPASSO */}
                <div className="bg-white/10 backdrop-blur-md px-4 py-3 rounded-2xl border border-white/10">
                  <span className="text-[10px] font-black uppercase tracking-widest text-indigo-200 block">
                    BPM / Compasso
                  </span>
                  <p className="text-sm font-black text-white mt-1">
                    {viewingSongDetails.bpm ? `${viewingSongDetails.bpm} BPM` : "—"}
                    {viewingSongDetails.timeSignature ? ` • ${viewingSongDetails.timeSignature}` : ""}
                  </p>
                </div>
              </div>
            </div>

            {/* Conteúdo rolável */}
            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 custom-scrollbar">
              {/* Tags */}
              {viewingSongDetails.tags && viewingSongDetails.tags.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {viewingSongDetails.tags.map((tag) => (
                    <span
                      key={tag}
                      className="px-3 py-1 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 rounded-full text-[10px] font-black uppercase tracking-wider border border-indigo-100 dark:border-indigo-800"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* YouTube / Link de Áudio */}
              {viewingSongDetails.link && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <Youtube className="w-4 h-4 text-red-500" /> Áudio / Vídeo de Referência
                  </h4>
                  {getYoutubeId(viewingSongDetails.link) ? (
                    <div className="aspect-video w-full rounded-2xl overflow-hidden shadow-lg border border-slate-200 dark:border-slate-800 bg-black">
                      <iframe
                        width="100%"
                        height="100%"
                        src={`https://www.youtube.com/embed/${getYoutubeId(viewingSongDetails.link)}`}
                        title="YouTube video player"
                        frameBorder="0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  ) : (
                    <a
                      href={viewingSongDetails.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-5 py-3 bg-slate-100 hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 hover:text-indigo-600 dark:hover:text-indigo-400 rounded-2xl text-xs font-bold transition-all border border-slate-200 dark:border-slate-700"
                    >
                      <ExternalLink className="w-4 h-4" /> Acessar Link de Referência da Música
                    </a>
                  )}
                </div>
              )}

              {/* Observações */}
              {viewingSongDetails.observations && (
                <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 rounded-2xl space-y-1">
                  <span className="text-[10px] font-black uppercase tracking-widest text-amber-800 dark:text-amber-300 flex items-center gap-1">
                    <Info className="w-3.5 h-3.5" /> Observações do Ministro / Arranjo
                  </span>
                  <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed font-medium">
                    {viewingSongDetails.observations}
                  </p>
                </div>
              )}

              {/* Cifra e Letra */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-indigo-500" /> Cifra e Letra Completa
                  </h4>
                  {viewingSongDetails.sheet && (
                    <button
                      type="button"
                      onClick={() => {
                        if (viewingSongDetails.sheet) {
                          navigator.clipboard.writeText(viewingSongDetails.sheet);
                          setCopiedSheet(true);
                          setTimeout(() => setCopiedSheet(false), 2000);
                        }
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                    >
                      {copiedSheet ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Copiada!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar Cifra</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {viewingSongDetails.sheet ? (
                  <div className="p-5 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-x-auto max-h-96">
                    <pre className="font-mono text-xs sm:text-sm text-slate-800 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
                      {viewingSongDetails.sheet}
                    </pre>
                  </div>
                ) : (
                  <div className="p-8 text-center bg-slate-50/70 dark:bg-slate-850/50 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                    <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Nenhuma cifra cadastrada para esta música ainda.
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      A cifra pode ser adicionada no módulo de Músicas pelo ministro ou quem a adicionou.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 sm:p-6 bg-slate-50 dark:bg-slate-850 border-t border-slate-100 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setViewingSongDetails(null)}
                className="px-6 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold transition-all cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
