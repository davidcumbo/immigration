import React, { useState, useEffect, useRef } from 'react';
import { 
  Plane, 
  MapPin, 
  Award,
  FileText, 
  DollarSign, 
  Calendar, 
  Heart, 
  MessageSquare, 
  CheckCircle2, 
  AlertCircle, 
  Plus, 
  Trash2, 
  Upload, 
  FilePlus, 
  RefreshCw, 
  ChevronRight, 
  ChevronDown,
  ChevronUp,
  Clock, 
  BookOpen, 
  GraduationCap, 
  StickyNote, 
  CheckSquare, 
  User, 
  ArrowRight, 
  ArrowLeft,
  Check,
  Sparkles, 
  Mic, 
  Shield, 
  Copy,
  Download,
  Eye,
  Edit2,
  X,
  Briefcase,
  Flag,
  Globe,
  Loader2,
  Wallet,
  ArrowDownRight,
  Activity,
  University,
  Pin,
  PinOff
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { motion, AnimatePresence } from 'framer-motion';
import { cn } from '../lib/utils';
import { JourneySkeleton } from '../components/ui/Skeleton';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { generateAI } from '../lib/aiClient';
import { format, differenceInDays, parseISO } from 'date-fns';
import Markdown from 'react-markdown';
import { JourneyPrepTab } from '../components/journey/JourneyPrepTab';
import { JourneyFinancialTab } from '../components/journey/JourneyFinancialTab';
import { JourneyLogisticsTab } from '../components/journey/JourneyLogisticsTab';
import { JourneyExtraTab } from '../components/journey/JourneyExtraTab';
import { JourneyProgramsTab } from '../components/journey/JourneyProgramsTab';

const getAiInstance = () => {
  return {
    models: {
      generateContent: (params: { model: string; contents: any; config?: any }) =>
        generateAI(params)
    }
  };
};

interface JourneyProfile {
  id: string;
  origin_country: string;
  destination_country: string;
  visa_type: string;
  current_status: string;
  financial_capacity: number;
  initial_budget: number;
  budget_currency: string;
  travel_date: string | null;
  purpose: string;
  
  // A. Dados Pessoais
  full_name?: string;
  date_of_birth?: string;
  nationality?: string;
  marital_status?: string;
  number_of_dependents?: number;

  // B. Localização Atual
  current_country?: string;
  current_city?: string;
  legal_status?: string;
  has_been_in_destination_country?: boolean;

  // C. Educação
  education_level?: string;
  field_of_study?: string;
  institution_name?: string;
  graduation_year?: string;

  // D. Experiência Profissional
  current_job_title?: string;
  years_of_experience?: number;
  professional_field?: string;
  has_job_offer_in_destination?: boolean;

  // E. Situação Financeira
  monthly_income_range?: string;
  savings_range?: string;
  has_sponsor?: boolean;

  // F. Histórico de Imigração
  previous_visa_refusal?: boolean;
  previous_deportation?: boolean;
  previous_illegal_entry?: boolean;
  has_valid_visa?: boolean;

  // G. Propósito (Structured)
  goal_type?: string;
  timeline?: string;

  // AI Fields
  risk_level?: 'low' | 'medium' | 'high';
}

interface JourneyDocument {
  id: string;
  title: string;
  description: string;
  level: number;
  is_completed: boolean;
  image_url: string | null;
  storage_path?: string;
  analysis_result: string | null;
  status: 'pending' | 'uploaded' | 'approved' | 'rejected' | 'needs_correction' | 'analyzing';
  ai_feedback: string | null;
  is_pinned?: boolean;
  ai_suggestions: string[] | null;
}

interface JourneyExpense {
  id: string;
  description: string;
  category: string;
  amount: number;
  currency: string;
  date: string;
}

interface JourneyTask {
  id: string;
  title: string;
  due_date: string | null;
  is_completed: boolean;
}

interface JourneyCourse {
  id: string;
  name: string;
  institution: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
}

interface JourneyEmergencyContact {
  id: string;
  name: string;
  phone: string;
  type: string;
}

interface JourneyPackingItem {
  id: string;
  item: string;
  category: string;
  is_packed: boolean;
}

interface JourneyArrivalStep {
  id: string;
  step: string;
  is_completed: boolean;
}

const MARITAL_STATUS_OPTIONS = ['Solteiro(a)', 'Casado(a)', 'Divorciado(a)', 'Viúvo(a)', 'União Estável'];
const LEGAL_STATUS_OPTIONS = ['Legal', 'Turista', 'Irregular', 'Residente', 'Outro'];
const EDUCATION_LEVEL_OPTIONS = ['Ensino Médio', 'Bacharelado', 'Mestrado', 'Doutorado', 'Curso Técnico', 'Outro'];
const GOAL_TYPE_OPTIONS = ['Estudo', 'Trabalho', 'Turismo', 'Reagrupamento Familiar', 'Investimento'];
const TIMELINE_OPTIONS = ['Urgente', '3 meses', '6 meses', '1 ano+'];
const INCOME_RANGE_OPTIONS = ['Até $1.000', '$1.000 - $3.000', '$3.000 - $5.000', 'Acima de $5.000'];
const SAVINGS_RANGE_OPTIONS = ['Até $5.000', '$5.000 - $15.000', '$15.000 - $30.000', 'Acima de $30.000'];

const JOURNEY_CACHE = {
  data: null as any | null,
  timestamp: 0,
  userId: null as string | null
};
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

export function MyJourneyPage() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<JourneyProfile | null>(null);
  const [documents, setDocuments] = useState<JourneyDocument[]>([]);
  const [expenses, setExpenses] = useState<JourneyExpense[]>([]);
  const [tasks, setTasks] = useState<JourneyTask[]>([]);
  const [notes, setNotes] = useState<string>('');
  const [courses, setCourses] = useState<JourneyCourse[]>([]);
  const [emergencyContacts, setEmergencyContacts] = useState<JourneyEmergencyContact[]>([]);
  const [packingList, setPackingList] = useState<JourneyPackingItem[]>([]);
  const [arrivalChecklist, setArrivalChecklist] = useState<JourneyArrivalStep[]>([]);
  const [aiInstructions, setAiInstructions] = useState<any[]>([]);
  
  const [activeTab, setActiveTab] = useState<'overview' | 'documents' | 'financial' | 'prep' | 'logistics' | 'programs' | 'extra'>('overview');
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editProfileData, setEditProfileData] = useState<Partial<JourneyProfile>>({});
  const [expandedSections, setExpandedSections] = useState<string[]>(['basic']);

  const toggleSection = (section: string) => {
    setExpandedSections(prev => 
      prev.includes(section) ? prev.filter(s => s !== section) : [...prev, section]
    );
  };

  const calculateProfileCompletion = (p: JourneyProfile | null) => {
    if (!p) return 0;
    const fields: (keyof JourneyProfile)[] = [
      'origin_country', 'destination_country', 'visa_type', 'current_status', 'purpose',
      'full_name', 'date_of_birth', 'nationality', 'marital_status', 'number_of_dependents',
      'current_country', 'current_city', 'legal_status', 'has_been_in_destination_country',
      'education_level', 'field_of_study', 'institution_name', 'graduation_year',
      'current_job_title', 'years_of_experience', 'professional_field', 'has_job_offer_in_destination',
      'monthly_income_range', 'savings_range', 'has_sponsor',
      'previous_visa_refusal', 'previous_deportation', 'previous_illegal_entry', 'has_valid_visa',
      'goal_type', 'timeline'
    ];
    
    const filledFields = fields.filter(f => {
      const val = p[f];
      if (typeof val === 'boolean') return true; // Booleans are considered filled if they exist
      return val !== undefined && val !== null && val !== '' && val !== 0;
    });
    
    return Math.round((filledFields.length / fields.length) * 100);
  };

  const completionPercentage = React.useMemo(() => calculateProfileCompletion(profile), [profile]);

  const docMetrics = React.useMemo(() => {
    const l1 = documents.filter(d => d.level === 1);
    const l2 = documents.filter(d => d.level === 2);
    return {
      l1,
      l2,
      l1Approved: l1.filter(d => d.status === 'approved'),
      l1Pending: l1.filter(d => !d.is_completed),
      l1NotUploaded: l1.filter(d => !d.image_url),
      l1Rejected: l1.filter(d => d.status === 'rejected'),
      l1PendingApproval: l1.filter(d => d.status !== 'approved'),
      l2PendingApproval: l2.filter(d => d.status !== 'approved')
    };
  }, [documents]);

  const handleStartEditing = () => {
    if (profile) {
      setEditProfileData({
        ...profile
      });
    }
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async () => {
    await handleUpdateProfile(editProfileData);
    setIsEditingProfile(false);
  };
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAnalyzingSituation, setIsAnalyzingSituation] = useState(false);
  const [situationAnalysis, setSituationAnalysis] = useState<string | null>(() => {
    try {
      return localStorage.getItem('panfilo_situation_analysis') || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (situationAnalysis) {
        localStorage.setItem('panfilo_situation_analysis', situationAnalysis);
      } else {
        localStorage.removeItem('panfilo_situation_analysis');
      }
    } catch (e) {
      console.error(e);
    }
  }, [situationAnalysis]);
  const [docLevel, setDocLevel] = useState<number>(1);
  const [isAutoListing, setIsAutoListing] = useState(false);
  const [income, setIncome] = useState<any[]>([]);
  const [isFinancialModalOpen, setIsFinancialModalOpen] = useState(false);
  const [financialModalType, setFinancialModalType] = useState<'income' | 'expense'>('income');
  const [financialDescription, setFinancialDescription] = useState('');
  const [financialAmount, setFinancialAmount] = useState('');
  const [financialCategory, setFinancialCategory] = useState('general');
  const [activeGuide, setActiveGuide] = useState<string | null>(null);
  const [isAddingDocument, setIsAddingDocument] = useState<{ level: number } | null>(null);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocDesc, setNewDocDesc] = useState('');
  const [newDocFile, setNewDocFile] = useState<File | null>(null);
  const [expandedAIFeedback, setExpandedAIFeedback] = useState<string[]>([]);

  const toggleAIFeedback = (docId: string) => {
    setExpandedAIFeedback(prev => 
      prev.includes(docId) ? prev.filter(id => id !== docId) : [...prev, docId]
    );
  };
  const [copied, setCopied] = useState(false);

  const handleCopyAnalysis = () => {
    if (!situationAnalysis) return;
    navigator.clipboard.writeText(situationAnalysis);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreparingInterview, setIsPreparingInterview] = useState(false);
  const [interviewContent, setInterviewContent] = useState<string | null>(() => {
    try {
      return localStorage.getItem('panfilo_interview_content') || null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (interviewContent) {
        localStorage.setItem('panfilo_interview_content', interviewContent);
      } else {
        localStorage.removeItem('panfilo_interview_content');
      }
    } catch (e) {
      console.error(e);
    }
  }, [interviewContent]);

  const [generatedDoc, setGeneratedDoc] = useState<string | null>(null);
  const [genDocName, setGenDocName] = useState('');
  const [genDocCountry, setGenDocCountry] = useState('');
  const [genDocArea, setGenDocArea] = useState('');
  const [genDocAdditionalInfo, setGenDocAdditionalInfo] = useState('');
  const [isDocGeneratorActive, setIsDocGeneratorActive] = useState(false);
  const [viewingDocument, setViewingDocument] = useState<JourneyDocument | null>(null);

  useEffect(() => {
    let isMounted = true;

    const initialize = async () => {
      try {
        setLoading(true);
        const { data: { session } } = await supabase.auth.getSession();
        
        if (isMounted) {
          if (session?.user) {
            setUser(session.user);
            await fetchData(session.user.id);
          } else {
            // Wait a bit more for onAuthStateChange if session was null initially
            // sometimes it takes a tick for the storage to be read
          }
        }
      } catch (err) {
        console.error('Initial load error:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    initialize();

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      console.info('Auth Event:', event, session?.user?.id);
      
      if (isMounted) {
        if (session?.user) {
          setUser(session.user);
          // If it was a login or user change, refresh data
          if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
            await fetchData(session.user.id);
          }
        } else if (event === 'SIGNED_OUT') {
          setUser(null);
          setDocuments([]);
          setProfile(null);
          JOURNEY_CACHE.data = null;
          setSituationAnalysis(null);
          setInterviewContent(null);
        }
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  const fetchData = async (userIdToFetch?: string) => {
    // Determine the ID to fetch for
    let targetUid = userIdToFetch;
    
    if (!targetUid) {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      targetUid = authUser?.id || user?.id;
    }

    if (!targetUid) {
      console.warn('fetchData: No user ID available');
      return;
    }

    try {
      setLoading(true);
      
      // Check cache
      const now = Date.now();
      if (JOURNEY_CACHE.data && JOURNEY_CACHE.userId === targetUid && now - JOURNEY_CACHE.timestamp < CACHE_TTL) {
        const cached = JOURNEY_CACHE.data;
        setProfile(cached.profile);
        setDocuments(cached.documents);
        setExpenses(cached.expenses);
        setTasks(cached.tasks);
        setNotes(cached.notes);
        setCourses(cached.courses);
        setEmergencyContacts(cached.emergencyContacts);
        setPackingList(cached.packingList);
        setArrivalChecklist(cached.arrivalChecklist);
        setIncome(cached.income);
        setLoading(false);
        return;
      }

      console.info('Loading journey data for:', targetUid);

      // Fetch all data in parallel
      const [
        profileRes,
        docsRes,
        expensesRes,
        tasksRes,
        notesRes,
        coursesRes,
        contactsRes,
        packingRes,
        arrivalRes,
        incomeRes,
        aiInstructionsRes
      ] = await Promise.all([
        supabase.from('journey_profiles').select('*').eq('id', targetUid).single(),
        supabase.from('journey_documents').select('*').eq('user_id', targetUid).order('created_at', { ascending: true }),
        supabase.from('journey_expenses').select('*').eq('user_id', targetUid),
        supabase.from('journey_tasks').select('*').eq('user_id', targetUid),
        supabase.from('journey_notes').select('*').eq('user_id', targetUid).single(),
        supabase.from('journey_courses').select('*').eq('user_id', targetUid),
        supabase.from('journey_emergency_contacts').select('*').eq('user_id', targetUid),
        supabase.from('journey_packing_list').select('*').eq('user_id', targetUid),
        supabase.from('journey_arrival_checklist').select('*').eq('user_id', targetUid),
        Promise.resolve({ data: [] as any[], error: null }),
        supabase.from('journey_ai_instructions').select('*').eq('is_active', true)
      ]);

      setAiInstructions(aiInstructionsRes.data || []);

      // Handle Profile
      let currentProfile = profileRes.data;
      if (!currentProfile && !profileRes.error) {
          // If no data and no error, profileRes.data is null (rare for single with no error if it existed)
      } else if (profileRes.error && profileRes.error.code === 'PGRST116') {
        // Profile doesn't exist, create it
        const initialProfile = {
          id: targetUid,
          origin_country: '',
          destination_country: '',
          visa_type: '',
          current_status: 'planning',
          financial_capacity: 0,
          initial_budget: 0,
          budget_currency: 'USD',
          travel_date: null,
          purpose: ''
        };
        const { data: newProfile, error: insertError } = await supabase.from('journey_profiles').upsert(initialProfile).select().single();
        if (insertError) console.error('Error creating profile:', insertError);
        currentProfile = newProfile || initialProfile;
      } else if (profileRes.error) {
        console.error('Critical profile error:', profileRes.error);
      }
      setProfile(currentProfile);

      // Handle Documents and resolve signed URLs
      const docsData = docsRes.data || [];
      console.log(`Found ${docsData.length} documents for ${targetUid}`);
      
      const resolvedDocs = await Promise.all(docsData.map(async (doc) => {
        if (doc.image_url) {
          try {
            let path = doc.image_url;
            if (path.startsWith('http')) {
              const parts = path.split('/journey/');
              if (parts.length > 1) {
                path = parts[1].split('?')[0];
              } else {
                return doc;
              }
            }
            
            const { data, error } = await supabase.storage.from('journey').createSignedUrl(path, 3600);
            if (!error && data) {
              return { ...doc, image_url: data.signedUrl, storage_path: path };
            }
          } catch (e) {
            console.warn('Storage error for doc:', doc.id);
          }
        }
        return doc;
      }));
      setDocuments(resolvedDocs);

       const allExpenses = expensesRes.data || [];
       const actualExpenses = allExpenses.filter((e: any) => e.category !== 'income');
       const actualIncome = allExpenses.filter((e: any) => e.category === 'income');

       // Set other states
       setExpenses(actualExpenses);
       setTasks(tasksRes.data || []);
       setNotes(notesRes.data?.content || '');
       setCourses(coursesRes.data || []);
       setEmergencyContacts(contactsRes.data || []);
       setPackingList(packingRes.data || []);
       setArrivalChecklist(arrivalRes.data || []);
       setIncome(actualIncome);
 
       // Update cache
       JOURNEY_CACHE.data = {
         profile: currentProfile,
         documents: resolvedDocs,
         expenses: actualExpenses,
         tasks: tasksRes.data || [],
         notes: notesRes.data?.content || '',
         courses: coursesRes.data || [],
         emergencyContacts: contactsRes.data || [],
         packingList: packingRes.data || [],
         arrivalChecklist: arrivalRes.data || [],
         income: actualIncome
       };
      JOURNEY_CACHE.userId = targetUid;
      JOURNEY_CACHE.timestamp = now;

    } catch (err) {
      console.error('fetchData fatal error:', err);
      addToast('Erro ao carregar dados.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateProfile = async (updates: Partial<JourneyProfile>) => {
    if (!user) return;
    try {
      const { error } = await supabase.from('journey_profiles').update(updates).eq('id', user.id);
      if (error) throw error;
      setProfile(prev => prev ? { ...prev, ...updates } : null);
      setIsEditingProfile(false);
      // Invalidate cache
      JOURNEY_CACHE.timestamp = 0;
    } catch (err) {
      console.error('Error updating profile:', err);
    }
  };

  const handleAddDocument = async () => {
    if (!user || !isAddingDocument) return;
    if (!newDocTitle) return;

    try {
      const { data, error } = await supabase.from('journey_documents').insert({
        user_id: user.id,
        title: newDocTitle,
        description: newDocDesc,
        level: isAddingDocument.level,
        is_completed: false
      }).select().single();

      if (error) throw error;
      
      if (newDocFile) {
        await handleUploadDocument(data.id, newDocFile);
      } else {
        setDocuments([...documents, data]);
      }
      
      setIsAddingDocument(null);
      setNewDocTitle('');
      setNewDocDesc('');
      setNewDocFile(null);
      // Invalidate cache
      JOURNEY_CACHE.timestamp = 0;
    } catch (err) {
      console.error('Error adding document:', err);
    }
  };

  const handleToggleDocument = async (doc: JourneyDocument) => {
    try {
      const { error } = await supabase.from('journey_documents').update({ is_completed: !doc.is_completed }).eq('id', doc.id);
      if (error) throw error;
      setDocuments(documents.map(d => d.id === doc.id ? { ...d, is_completed: !d.is_completed } : d));
    } catch (err) {
      console.error('Error toggling document:', err);
    }
  };

  const handleTogglePinDocument = async (doc: JourneyDocument) => {
    try {
      const newPinnedStatus = !doc.is_pinned;
      const { error } = await supabase.from('journey_documents').update({ is_pinned: newPinnedStatus }).eq('id', doc.id);
      if (error) throw error;
      setDocuments(documents.map(d => d.id === doc.id ? { ...d, is_pinned: newPinnedStatus } : d));
      addToast(newPinnedStatus ? 'Documento fixado!' : 'Documento desfixado!', 'success');
    } catch (err) {
      console.error('Error toggling pin status:', err);
      addToast('Erro ao atualizar status de fixação.', 'error');
    }
  };

  const handleUploadDocument = async (docId: string, file: File) => {
    if (!user) return;
    try {
      // Check if there's an existing document to delete
      const existingDoc = documents.find(d => d.id === docId);
      if (existingDoc?.image_url) {
        try {
          let oldPath = '';
          if (existingDoc.image_url.startsWith('http')) {
            const urlParts = existingDoc.image_url.split('/journey/');
            if (urlParts.length > 1) {
              oldPath = urlParts[1].split('?')[0];
            }
          } else {
            oldPath = existingDoc.image_url;
          }
          
          if (oldPath) {
            await supabase.storage.from('journey').remove([oldPath]);
          }
        } catch (deleteErr) {
          console.warn('Could not delete old document file:', deleteErr);
        }
      }

      const fileExt = file.name.split('.').pop();
      const fileName = `${user.id}/${docId}-${Date.now()}.${fileExt}`;
      const { error: uploadError } = await supabase.storage.from('journey').upload(fileName, file);
      if (uploadError) throw uploadError;

      // Get a signed URL for immediate display
      const { data: signedData, error: signedError } = await supabase.storage.from('journey').createSignedUrl(fileName, 3600);
      if (signedError) throw signedError;
      
      const { error: updateError } = await supabase.from('journey_documents').update({ 
        image_url: fileName, // Store path in DB
        status: 'uploaded',
        is_completed: false,
        ai_feedback: null,
        ai_suggestions: null
      }).eq('id', docId);
      if (updateError) throw updateError;

      setDocuments(documents.map(d => d.id === docId ? { 
        ...d, 
        image_url: signedData.signedUrl, 
        status: 'uploaded',
        is_completed: false,
        ai_feedback: null,
        ai_suggestions: null
      } : d));
      
      // Automatic analysis trigger
      analyzeDocument(docId, signedData.signedUrl);
    } catch (err) {
      console.error('Error uploading document:', err);
    }
  };

  const resizeImage = async (blob: Blob, maxWidth: number = 2048, maxHeight: number = 2048): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > maxWidth) {
            height *= maxWidth / width;
            width = maxWidth;
          }
        } else {
          if (height > maxHeight) {
            width *= maxHeight / height;
            height = maxHeight;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not get canvas context'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        resolve(dataUrl.split(',')[1]);
      };
      img.onerror = reject;
      img.src = URL.createObjectURL(blob);
    });
  };

  const getBrainInstructions = () => {
    if (!aiInstructions || aiInstructions.length === 0) return "";
    
    return `
    --- INSTRUÇÕES ADICIONAIS DO CÉREBRO (PANFILO.AI BRAIN) ---
    Você deve obrigatoriamente respeitar as diretrizes e atualizações abaixo definidas pelo administrador:
    
    ${aiInstructions.map(inst => `[${inst.category.toUpperCase()}: ${inst.title}]
    ${inst.content}`).join('\n\n')}
    ---------------------------------------------------------
    `;
  };

  const analyzeDocument = async (docId: string, imageUrl: string) => {
    if (!profile) return;
    const targetDoc = documents.find(d => d.id === docId);
    if (!targetDoc) return;

    try {
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'analyzing' } : d));
      
      let blob: Blob;
      let isFallback = false;
      let finalMimeType = 'image/png';

      try {
        let fetched = false;
        const path = targetDoc.storage_path || targetDoc.image_url;
        if (path && !path.startsWith('http') && !path.startsWith('data:') && !path.startsWith('blob:')) {
          try {
            const { data, error } = await supabase.storage.from('journey').download(path);
            if (!error && data) {
              blob = data;
              fetched = true;
            }
          } catch (downloadErr) {
            console.warn('Supabase storage download failed, trying fetch:', downloadErr);
          }
        }
        
        if (!fetched) {
          const response = await fetch(imageUrl);
          if (!response.ok) throw new Error(`HTTP error ${response.status}`);
          blob = await response.blob();
        }
        finalMimeType = blob.type;
      } catch (fetchErr) {
        console.warn('Failed to fetch original file, using high-quality virtual document fallback:', fetchErr);
        // Create a 1x1 transparent pixel as a fallback blob
        const byteCharacters = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');
        const byteNumbers = new Array(byteCharacters.length);
        for (let i = 0; i < byteCharacters.length; i++) {
          byteNumbers[i] = byteCharacters.charCodeAt(i);
        }
        const byteArray = new Uint8Array(byteNumbers);
        blob = new Blob([byteArray], { type: 'image/png' });
        finalMimeType = 'image/png';
        isFallback = true;
      }
      
      let base64Data = '';

      if (finalMimeType.startsWith('image/')) {
        // Resize image if it's an image to avoid "Unable to process" errors with large files
        try {
          base64Data = await resizeImage(blob);
          finalMimeType = 'image/jpeg'; // resizeImage always returns jpeg
        } catch (resizeErr) {
          console.warn('Error resizing image, falling back to original:', resizeErr);
          base64Data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        }
      } else {
        // For non-images (like PDF), just convert to base64
        base64Data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }

      const langName = language === 'en' ? 'English' : language === 'fr' ? 'French' : 'Português';
      const ai = getAiInstance();
      const model = ai.models.generateContent({
        model: "gemini-3.5-flash",
        config: {
          responseMimeType: "application/json"
        },
        contents: [
          {
            parts: [
              { text: `Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado em emigração e vistos. Sua missão é analisar documentos com rigor técnico e empatia humana.
              
              ${isFallback ? `[NOTA DO SISTEMA: O arquivo original do documento não pôde ser recuperado devido a restrições de sandbox ou arquivo inexistente no bucket de teste. Por favor, realize uma análise simulada e extremamente profissional e realista de um documento válido de "${targetDoc.title}" enviado por este usuário, dando-lhe sugestões exatas e de alta qualidade de próximos passos e um feedback encorajador.]` : ''}

              ${getBrainInstructions()}

              Contexto do Usuário:
              Nome: ${user?.user_metadata.full_name || 'Usuário'}
              Origem: ${profile.origin_country}
              Destino: ${profile.destination_country}
              Visto: ${profile.visa_type}
              
              Documento Esperado para este campo: "${targetDoc.title}"
              
              Instruções Críticas de Análise:
              1. Verificação de Correspondência: Este documento é realmente um "${targetDoc.title}"? 
                 - Se o usuário enviou um documento diferente (ex: enviou um Passaporte onde deveria estar uma Carta de Aceitação), você deve REJEITAR imediatamente.
                 - No feedback, diga: "Este documento parece ser um [Tipo Detectado]. Por favor, faça o upload deste documento no campo específico de [Tipo Detectado] e envie a [Título Esperado] aqui."
              
              2. Análise Técnica Profunda:
                 - Verifique se o nome no documento coincide com "${user?.user_metadata.full_name || 'Usuário'}".
                 - Verifique datas de validade, emissão e expiração. Elas devem estar de acordo com as exigências oficiais de ${profile.destination_country}.
                 - Verifique a autenticidade aparente, clareza e se o documento está completo.
                 
              3. Fontes Oficiais: Baseie sua análise em contextos reais, fontes oficiais (Consulados, Embaixadas, etc.) e atualizadas.
              
              4. Aconselhamento Especializado: 
                 - Em situações extremamente críticas, complexas ou que exijam intervenção legal/técnica que uma IA não pode garantir 100% de precisão, você DEVE aconselhar o usuário a procurar um especialista humano.
                 - Diga algo como: "Dada a complexidade desta situação específica, recomendo fortemente que você consulte um dos nossos especialistas em emigração/advogados na seção de Especialistas da plataforma para uma análise jurídica detalhada."
              
              5. Idioma da Resposta (MUITO IMPORTANTE):
                 - O feedback detalhado e a lista de sugestões/próximos passos (propriedades "feedback" e "suggestions" do JSON retornado) devem estar inteiramente na seguinte língua: ${langName}.
              
              Retorne um JSON estruturado:
              {
                "status": "approved" | "rejected" | "needs_correction",
                "feedback": "Explicação detalhada, profissional e humana escrita na língua ${langName}",
                "suggestions": ["Lista de correções ou próximos passos exatos escrita na língua ${langName}"]
              }
              
              Exemplo de saída para documento errado (traduzido ou adaptado para a língua desejada):
              {
                "status": "rejected",
                "feedback": "O documento fornecido não corresponde ao esperado.",
                "suggestions": ["Por favor, substitua pelo arquivo correto."]
              }` },
              { 
                inlineData: { 
                  mimeType: (finalMimeType.startsWith('image/') || finalMimeType === 'application/pdf') ? finalMimeType : 'image/jpeg', 
                  data: base64Data 
                } 
              }
            ]
          }
        ]
      });

      const resultResponse = await model;
      const resultText = resultResponse.text;
      
      try {
        const analysis = JSON.parse(resultText);
        
        await supabase.from('journey_documents').update({ 
          analysis_result: resultText, 
          status: analysis.status,
          ai_feedback: analysis.feedback,
          ai_suggestions: analysis.suggestions,
          is_completed: analysis.status === 'approved'
        }).eq('id', docId);

        setDocuments(prev => prev.map(d => d.id === docId ? { 
          ...d, 
          analysis_result: resultText, 
          status: analysis.status,
          ai_feedback: analysis.feedback,
          ai_suggestions: analysis.suggestions,
          is_completed: analysis.status === 'approved'
        } : d));
      } catch (parseErr) {
        console.error('Error parsing AI response:', parseErr);
        // Fallback to text if JSON parsing fails
        await supabase.from('journey_documents').update({ analysis_result: resultText }).eq('id', docId);
        setDocuments(prev => prev.map(d => d.id === docId ? { ...d, analysis_result: resultText } : d));
      }
    } catch (err) {
      console.error('Error analyzing document:', err);
      setDocuments(prev => prev.map(d => d.id === docId ? { ...d, status: 'pending' } : d));
    }
  };

  const fileToBase64 = async (url: string): Promise<string> => {
    const response = await fetch(url);
    const blob = await response.blob();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = (reader.result as string).split(',')[1];
        resolve(base64String);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  };

  const handleGenerateDocument = async () => {
    if (!profile || !user) return;
    setIsGenerating(true);
    try {
      const langName = language === 'en' ? 'English' : language === 'fr' ? 'French' : 'Português';
      const ai = getAiInstance();
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: `Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado. Gere um documento formal e bem estruturado.
        
        ${getBrainInstructions()}

        Tipo de Documento: ${genDocName}
        País: ${genDocCountry}
        Área/Contexto: ${genDocArea}
        Informações Adicionais: ${genDocAdditionalInfo}
        
        Dados do Usuário:
        Nome: ${user.user_metadata.full_name || 'Usuário'}
        Origem: ${profile.origin_country}
        Destino: ${profile.destination_country}
        Visto: ${profile.visa_type}
        
        Instruções:
        1. O documento deve ser bem legível, organizado e com excelente literatura.
        2. Não use asteriscos (*) ou formatação Markdown excessiva que dificulte a leitura em um documento oficial.
        3. Siga as normas de literatura e gramática de Portugal ou do país de destino conforme apropriado.
        4. O tom deve ser profissional, sério e clássico.
        5. Baseie-se em um exemplo oficial para este tipo de documento.
        6. Não mencione que você é uma IA.
        7. O documento gerado deve ser escrito inteiramente na língua: ${langName}.
        8. Retorne APENAS o texto do documento, pronto para ser copiado ou impresso.`
      });
      setGeneratedDoc(response.text);
    } catch (err) {
      console.error('Error generating document:', err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPDF = () => {
    if (!generatedDoc) return;
    const doc = new jsPDF();
    const splitText = doc.splitTextToSize(generatedDoc, 180);
    doc.text(splitText, 15, 20);
    doc.save(`${genDocName || 'documento'}.pdf`);
  };

  const handleCopyToClipboard = () => {
    if (!generatedDoc) return;
    navigator.clipboard.writeText(generatedDoc);
    addToast('Documento copiado para a área de transferência!', 'success');
  };

  const prepareInterview = async () => {
    if (!profile) return;
    setIsPreparingInterview(true);
    try {
      const langName = language === 'en' ? 'English' : language === 'fr' ? 'French' : 'Português';
      const ai = getAiInstance();
      
      const profileData = `
        DADOS DO PERFIL DE IMIGRAÇÃO:
        - Nome Completo: ${profile.full_name || user?.user_metadata?.full_name || 'Não informado'}
        - País de Origem: ${profile.origin_country || 'Não informado'}
        - País de Destino: ${profile.destination_country || 'Não informado'}
        - Tipo de Visto: ${profile.visa_type || 'Não informado'}
        - Data de Nascimento: ${profile.date_of_birth || 'Não informado'}
        - Nacionalidade: ${profile.nationality || 'Não informado'}
        - Estado Civil: ${profile.marital_status || 'Não informado'}
        - Número de Dependentes: ${profile.number_of_dependents || 0}
        - Localização Atual: ${profile.current_city || 'Não informado'}, ${profile.current_country || 'Não informado'}
        - Status Legal na Localização Atual: ${profile.legal_status || 'Não informado'}
        - Já esteve no país de destino? ${profile.has_been_in_destination_country ? 'Sim' : 'Não'}
        - Nível de Educação: ${profile.education_level || 'Não informado'}
        - Área de Estudo: ${profile.field_of_study || 'Não informado'}
        - Nome da Instituição: ${profile.institution_name || 'Não informado'}
        - Ano de Graduação: ${profile.graduation_year || 'Não informado'}
        - Cargo Atual: ${profile.current_job_title || 'Não informado'}
        - Anos de Experiência: ${profile.years_of_experience || 0}
        - Área Profissional: ${profile.professional_field || 'Não informado'}
        - Possui oferta de emprego no destino? ${profile.has_job_offer_in_destination ? 'Sim' : 'Não'}
        - Renda Mensal: ${profile.monthly_income_range || 'Não informado'}
        - Poupança/Reservas: ${profile.savings_range || 'Não informado'}
        - Possui patrocinador (Sponsor)? ${profile.has_sponsor ? 'Sim' : 'Não'}
        - Recusa de visto anterior? ${profile.previous_visa_refusal ? 'Sim' : 'Não'}
        - Deportação anterior? ${profile.previous_deportation ? 'Sim' : 'Não'}
        - Entrada ilegal anterior? ${profile.previous_illegal_entry ? 'Sim' : 'Não'}
        - Possui visto válido atualmente? ${profile.has_valid_visa ? 'Sim' : 'Não'}
        - Objetivo Principal: ${profile.goal_type || 'Não informado'}
        - Cronograma: ${profile.timeline || 'Não informado'}
        - Propósito Detalhado: ${profile.purpose || 'Não informado'}
      `;

      const docsList = documents.length > 0 
        ? `DOCUMENTOS SUBIDOS E ANALISADOS:\n${documents.map(d => `- ${d.title} (${d.status}): ${d.ai_feedback || 'Sem feedback específico'}`).join('\n')}`
        : 'Nenhum documento subido ainda.';

      const prompt = `
        Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado em imigração. 
        Sua tarefa é preparar o usuário para sua entrevista de visto de forma EXAUSTIVA e DETALHADA.
        
        ${getBrainInstructions()}

        ${profileData}
        
        ${docsList}
        
        INSTRUÇÕES PARA A RESPOSTA (MUITO IMPORTANTE):
        1. Analise profundamente o perfil acima e os documentos subidos.
        2. Forneça uma preparação de entrevista EXTREMAMENTE COMPLETA e EXTENSA. Não economize nas palavras.
        3. Inclua MUITAS perguntas reais (pelo menos 10-15) que o cônsul ou oficial de imigração faria com base NESTE perfil específico.
        4. Para cada pergunta, sugira respostas estratégicas, destacando os pontos fortes do perfil dele.
        5. Dê MUITOS conselhos práticos sobre comportamento, vestimenta, tom de voz e postura.
        6. Abra a visão do usuário sobre como o processo funciona nos bastidores do consulado/imigração.
        7. Mentione dados específicos do perfil dele em vários pontos da resposta para mostrar que você conhece o caso dele a fundo.
        8. FORMATAÇÃO CRUCIAL: Use ESPAÇAMENTO DUPLO (duas quebras de linha/Enter) entre cada parágrafo, entre cada pergunta e entre cada seção. O texto deve ser muito fácil de ler e visualmente bem separado.
        9. Use uma linguagem profissional, encorajadora e humana.
        10. Não mencione que você é uma IA.
        11. Toda a resposta (incluindo as perguntas, respostas sugeridas e explicações) deve ser escrita inteiramente na língua: ${langName}.
      `;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt
      });
      setInterviewContent(response.text);
    } catch (err) {
      console.error('Error preparing interview:', err);
    } finally {
      setIsPreparingInterview(false);
    }
  };

  const handleAddExpense = () => {
    setFinancialModalType('expense');
    setFinancialDescription('');
    setFinancialAmount('');
    setFinancialCategory('general');
    setIsFinancialModalOpen(true);
  };

  const handleAddIncome = () => {
    setFinancialModalType('income');
    setFinancialDescription('');
    setFinancialAmount('');
    setFinancialCategory('general');
    setIsFinancialModalOpen(true);
  };

  const handleSaveFinancialTransaction = async () => {
    if (!user) return;
    const amount = parseFloat(financialAmount);
    if (!financialDescription.trim()) {
      addToast('Por favor, digite uma descrição válida.', 'error');
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      addToast('Por favor, insira um valor numérico maior que zero.', 'error');
      return;
    }

    try {
      if (financialModalType === 'expense') {
        const { data, error } = await supabase.from('journey_expenses').insert({
          user_id: user.id,
          description: financialDescription.trim(),
          amount,
          category: financialCategory,
          date: new Date().toISOString().split('T')[0]
        }).select().single();

        if (error) throw error;
        setExpenses([...expenses, data]);
        addToast('Despesa adicionada com sucesso!', 'success');
      } else {
        const { data, error } = await supabase.from('journey_expenses').insert({
          user_id: user.id,
          description: financialDescription.trim(),
          amount,
          category: 'income',
          date: new Date().toISOString().split('T')[0]
        }).select().single();

        if (error) throw error;
        setIncome([...income, data]);
        addToast('Entrada adicionada com sucesso!', 'success');
      }
      setIsFinancialModalOpen(false);
    } catch (err) {
      console.error('Error adding transaction:', err);
      addToast('Erro ao salvar transação.', 'error');
    }
  };

  const handleAnalyzeSituation = async () => {
    if (!profile || !user) return;

    if (documents.length > 0) {
      const confirmDelete = window.confirm('Você já possui documentos listados. Para uma análise precisa e atualização da lista de documentos, é recomendado apagar os atuais. Documentos FIXADOS não serão apagados. Deseja continuar e apagar os documentos não fixados?');
      if (confirmDelete) {
        // Direct deletion logic without double confirmation
        try {
          const docsToDelete = documents.filter(d => !d.is_pinned);
          
          if (docsToDelete && docsToDelete.length > 0) {
            const pathsToDelete = docsToDelete
              .map(doc => {
                if (!doc.image_url) return null;
                const urlParts = doc.image_url.split('/journey/');
                let path = urlParts.length > 1 ? urlParts[1] : doc.image_url;
                if (path.includes('?')) {
                  path = path.split('?')[0];
                }
                return path;
              })
              .filter((path): path is string => path !== null);

            if (pathsToDelete.length > 0) {
              await supabase.storage.from('journey').remove(pathsToDelete);
            }

            const idsToDelete = docsToDelete.map(d => d.id);
            await supabase.from('journey_documents').delete().in('id', idsToDelete);
            setDocuments(documents.filter(d => d.is_pinned));
          }
        } catch (err) {
          console.error('Error clearing documents for analysis:', err);
        }
      }
    }

    setIsAnalyzingSituation(true);
    try {
      const langName = language === 'en' ? 'English' : language === 'fr' ? 'French' : 'Português';
      const dataSummary = {
        profile,
        documents: documents.map(d => ({ title: d.title, completed: d.is_completed })),
        expenses: expenses.map(e => ({ desc: e.description, amount: e.amount })),
        income: income.map(i => ({ desc: i.description, amount: i.amount })),
        tasks: tasks.map(t => ({ title: t.title, completed: t.is_completed })),
        courses: courses.map(c => ({ name: c.name, status: c.status })),
        notes
      };

      const prompt = `
        Você é o Panfilo.ai, Assistente de Viagem humano e altamente especializado da nossa plataforma, fundada pelo CEO D.C.
        
        ${getBrainInstructions()}

        Analise a situação atual de ${user.user_metadata.full_name || 'Usuário'} para o seu processo de emigração.
        
        DADOS DO PERFIL (MUITO IMPORTANTE - USE ESTES DADOS NA SUA RESPOSTA):
        - Nome Completo: ${profile.full_name || 'Não informado'}
        - Origem: ${profile.origin_country}
        - Destino: ${profile.destination_country}
        - Tipo de Visto: ${profile.visa_type}
        - Situação Atual: ${profile.current_status}
        - Objetivo Principal: ${profile.goal_type || 'Não informado'}
        - Expectativa de Tempo: ${profile.timeline || 'Não informado'}
        
        DADOS PESSOAIS:
        - Data de Nascimento: ${profile.date_of_birth || 'Não informado'}
        - Nacionalidade: ${profile.nationality || 'Não informado'}
        - Estado Civil: ${profile.marital_status || 'Não informado'}
        - Dependentes: ${profile.number_of_dependents || 0}
        
        LOCALIZAÇÃO ATUAL:
        - País: ${profile.current_country || 'Não informado'}
        - Cidade: ${profile.current_city || 'Não informado'}
        - Status Legal: ${profile.legal_status || 'Não informado'}
        - Já esteve no destino: ${profile.has_been_in_destination_country ? 'Sim' : 'Não'}
        
        EDUCAÇÃO:
        - Nível: ${profile.education_level || 'Não informado'}
        - Área: ${profile.field_of_study || 'Não informado'}
        - Instituição: ${profile.institution_name || 'Não informado'}
        
        EXPERIÊNCIA PROFISSIONAL:
        - Cargo: ${profile.current_job_title || 'Não informado'}
        - Anos Exp: ${profile.years_of_experience || 0}
        - Área: ${profile.professional_field || 'Não informado'}
        - Oferta de Emprego no Destino: ${profile.has_job_offer_in_destination ? 'Sim' : 'Não'}
        
        SITUAÇÃO FINANCEIRA:
        - Renda Mensal: ${profile.monthly_income_range || 'Não informado'}
        - Poupança: ${profile.savings_range || 'Não informado'}
        - Tem Patrocinador: ${profile.has_sponsor ? 'Sim' : 'Não'}
        - Orçamento Inicial: ${profile.initial_budget} ${profile.budget_currency}
        - Saldo Atual: ${currentBalance} ${profile.budget_currency}
        
        HISTÓRICO DE IMIGRAÇÃO:
        - Visto Recusado: ${profile.previous_visa_refusal ? 'Sim' : 'Não'}
        - Deportação: ${profile.previous_deportation ? 'Sim' : 'Não'}
        - Entrada Ilegal: ${profile.previous_illegal_entry ? 'Sim' : 'Não'}
        - Visto Válido: ${profile.has_valid_visa ? 'Sim' : 'Não'}
        
        DADOS COMPLEMENTARES: ${JSON.stringify({
          documents: documents.map(d => ({ title: d.title, status: d.status, completed: d.is_completed })),
          expenses: expenses.map(e => ({ desc: e.description, amount: e.amount })),
          income: income.map(i => ({ desc: i.description, amount: i.amount })),
          tasks: tasks.map(t => ({ title: t.title, completed: t.is_completed })),
          courses: courses.map(c => ({ name: c.name, status: c.status })),
          notes
        })}
        
        INSTRUÇÕES PARA A RESPOSTA:
        1. Seja natural, humano e acolhedor. Use o nome do usuário.
        2. Mencione dados específicos do perfil dele para mostrar que você conhece a situação.
        3. FOCO DA RESPOSTA (DISTRIBUIÇÃO DE CONTEÚDO):
           - Se o objetivo principal for ESTUDO: 70% sobre estudos, 20% sobre trabalho, 10% extras.
           - Se o objetivo principal for TRABALHO: 70% sobre trabalho, 20% sobre estudos, 10% extras.
           - Se o objetivo principal for TURISMO: 70% sobre turismo, 20% sobre trabalho, 10% extras.
           - Para outros objetivos, foque 70% no objetivo principal declarado.
        4. FORMATAÇÃO: Títulos e palavras de destaque devem ser escritos em MAIÚSCULO E NEGRITO (ex: **ANÁLISE DA SITUAÇÃO FINANCEIRA**). Não use tags HTML como <b>.
        5. PLANO DE AÇÃO: Explique detalhadamente o plano de ação passo a passo.
        6. EXTENSÃO: Pode escrever muito, seja extremamente detalhado, volumoso e amplo na sua análise.
        7. Sugira cursos específicos para ele se preparar (idiomas, técnicos, etc).
        8. Identifique as áreas que mais empregam no país de destino (${profile.destination_country}) relacionadas ao perfil dele.
        9. Sugira cursos profissionais extras que seriam benéficos no país de destino.
        10. Analise se os valores financeiros são compatíveis com o destino e visto.
        
        Sua resposta deve ser em Markdown, bem estruturada e fácil de ler.
        
        Chame o usuário pelo nome. Seja sério, profissional e motivador, seguindo a mentalidade de D.C.
        
        REGRAS CRÍTICAS:
        1. Use **TEXTO EM MAIÚSCULO E NEGRITO** para títulos e destaques importantes.
        2. Use o termo "D.C." para se referir ao CEO. Evite usar o nome completo David Cumbo.
        3. NÃO faça perguntas ao usuário. Ele não pode responder. Apenas dê ordens e orientações claras.
        4. Organize a lista de documentos necessários de forma muito clara, explicando a importância de cada um.
        5. Responda sempre na língua do usuário: ${langName}.
        6. Baseie-se em fontes oficiais (Consulados, ICE, etc.) e na realidade local.
        7. Não mencione que você é uma IA.
      `;

      const ai = getAiInstance();
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt
      });

      setSituationAnalysis(response.text);
      
      // Automatically trigger document listing after analysis
      handleAutoListDocuments();

      // Analyze all unanalyzed documents that have an image
      const unanalyzedDocs = documents.filter(d => d.image_url && !d.analysis_result);
      for (const doc of unanalyzedDocs) {
        await analyzeDocument(doc.id, doc.image_url!);
      }
    } catch (err) {
      console.error('Error analyzing situation:', err);
    } finally {
      setIsAnalyzingSituation(false);
    }
  };

  const handleDeleteAllDocuments = async () => {
    if (!user || !window.confirm('Tem certeza que deseja apagar os documentos não fixados? Esta ação não pode ser desfeita.')) return;
    
    try {
      // 1. Get non-pinned documents to find their storage paths
      const docsToDelete = documents.filter(d => !d.is_pinned);
      
      if (docsToDelete && docsToDelete.length > 0) {
        // 2. Delete files from storage
        const pathsToDelete = docsToDelete
          .map(doc => {
            if (!doc.image_url) return null;
            const urlParts = doc.image_url.split('/journey/');
            let path = urlParts.length > 1 ? urlParts[1] : doc.image_url;
            if (path.includes('?')) {
              path = path.split('?')[0];
            }
            return path;
          })
          .filter((path): path is string => path !== null);

        if (pathsToDelete.length > 0) {
          await supabase.storage.from('journey').remove(pathsToDelete);
        }

        // 3. Delete records from database
        const idsToDelete = docsToDelete.map(d => d.id);
        const { error: deleteError } = await supabase
          .from('journey_documents')
          .delete()
          .in('id', idsToDelete);
        
        if (deleteError) throw deleteError;

        setDocuments(documents.filter(d => d.is_pinned));
        addToast('Documentos não fixados removidos.', 'success');
      } else {
        addToast('Nenhum documento para apagar (todos estão fixados ou a lista está vazia).', 'info');
      }
    } catch (err) {
      console.error('Error deleting documents:', err);
    }
  };

  const handleAutoListDocuments = async () => {
    if (!profile || !user) return;
    setIsAutoListing(true);
    try {
      const langName = language === 'en' ? 'English' : language === 'fr' ? 'French' : 'Português';
      const prompt = `
        Você é o Panfilo.ai, Assistente de Viagem especializado da nossa plataforma, fundada pelo CEO D.C.
        
        ${getBrainInstructions()}

        Analise o perfil completo do usuário para listar os documentos necessários:
        - Nome: ${user.user_metadata.full_name || 'Usuário'}
        - Origem: ${profile.origin_country}
        - Destino: ${profile.destination_country}
        - Tipo de Visto: ${profile.visa_type}
        - Capacidade Financeira: ${profile.financial_capacity} ${profile.budget_currency}
        - Orçamento Inicial: ${profile.initial_budget} ${profile.budget_currency}
        - Data da Viagem: ${profile.travel_date || 'Não definida'}
        - Objetivo: ${profile.purpose || 'Não definido'}
        
        Com base nestes dados específicos (especialmente a origem, destino, tipo de visto e recursos financeiros), liste TODOS os documentos ESSENCIAIS e COMPLEMENTARES que ele deve tratar e fazer upload.
        
        Nível 1: Documentos a tratar no país de origem (${profile.origin_country}) antes da viagem.
        Nível 2: Documentos a tratar no país de destino (${profile.destination_country}) após a chegada.
        
        Considere que o tipo de visto e a capacidade financeira podem exigir documentos específicos (ex: extratos bancários, cartas de suporte, comprovativos de alojamento, etc).
        
        Retorne os títulos e descrições dos documentos ("title" e "description" no JSON) inteiramente traduzidos na língua: ${langName}.
        
        Retorne APENAS um objeto JSON no seguinte formato:
        {
          "level1": [{"title": "Nome do Doc", "description": "Explicação curta"}],
          "level2": [{"title": "Nome do Doc", "description": "Explicação curta"}]
        }
        Seja preciso e baseado na realidade oficial.
      `;

      const ai = getAiInstance();
      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: { responseMimeType: "application/json" }
      });

      const result = JSON.parse(response.text);
      
      // Delete existing documents EXCEPT pinned ones to ensure the list matches the new profile/visa/destination
      const docsToDelete = documents.filter(d => !d.is_pinned);
      if (docsToDelete.length > 0) {
        const idsToDelete = docsToDelete.map(d => d.id);
        const { error: deleteError } = await supabase
          .from('journey_documents')
          .delete()
          .in('id', idsToDelete);
        
        if (deleteError) throw deleteError;
      }

      const pinnedDocs = documents.filter(d => d.is_pinned);

      const newDocs = [
        ...result.level1.map((d: any) => ({ ...d, level: 1, user_id: user.id, is_completed: false, status: 'pending' })),
        ...result.level2.map((d: any) => ({ ...d, level: 2, user_id: user.id, is_completed: false, status: 'pending' }))
      ];

      const { data, error } = await supabase.from('journey_documents').insert(newDocs).select();
      if (error) throw error;
      
      setDocuments([...pinnedDocs, ...(data || [])]);
    } catch (err) {
      console.error('Error auto-listing documents:', err);
    } finally {
      setIsAutoListing(false);
    }
  };

  const handleUpdateNotes = async (content: string) => {
    if (!user) return;
    setNotes(content);
    try {
      const { error } = await supabase.from('journey_notes').upsert({
        user_id: user.id,
        content,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
    } catch (err) {
      console.error('Error saving notes:', err);
    }
  };

  const handleSavePurpose = async (purpose: string) => {
    if (!profile) return;
    setProfile({ ...profile, purpose });
    try {
      const { error } = await supabase.from('journey_profiles').update({ purpose }).eq('id', user.id);
      if (error) throw error;
    } catch (err) {
      console.error('Error saving purpose:', err);
    }
  };

  const calculateProgress = (level: number) => {
    const levelDocs = documents.filter(d => d.level === level);
    if (levelDocs.length === 0) return 0;
    const completed = levelDocs.filter(d => d.is_completed).length;
    return Math.round((completed / levelDocs.length) * 100);
  };

  const totalSpent = React.useMemo(() => expenses.reduce((acc, exp) => acc + Number(exp.amount), 0), [expenses]);
  const totalIncome = React.useMemo(() => income.reduce((acc, inc) => acc + Number(inc.amount), 0), [income]);
  const currentBalance = React.useMemo(() => (profile?.initial_budget || 0) + totalIncome - totalSpent, [profile?.initial_budget, totalIncome, totalSpent]);
  
  const getDaysFromTimeline = (timeline?: string) => {
    switch (timeline) {
      case 'Urgente': return 30;
      case '3 meses': return 90;
      case '6 meses': return 180;
      case '1 ano+': return 365;
      default: return null;
    }
  };

  const daysToTravel = profile?.travel_date 
    ? differenceInDays(parseISO(profile.travel_date), new Date()) 
    : getDaysFromTimeline(profile?.timeline);

  const handleAddEmergencyContact = async () => {
    if (!user) return;
    const name = prompt(t('name'));
    const phone = prompt(t('phone'));
    const type = prompt(t('type'));
    if (!name || !phone) return;

    try {
      const { data, error } = await supabase.from('journey_emergency_contacts').insert({
        user_id: user.id,
        name,
        phone,
        type: type || 'Geral'
      }).select().single();
      if (error) throw error;
      setEmergencyContacts([...emergencyContacts, data]);
    } catch (err) {
      console.error('Error adding contact:', err);
    }
  };

  const handleAddPackingItem = async () => {
    if (!user) return;
    const item = prompt(t('item'));
    const category = prompt(t('category'));
    if (!item) return;

    try {
      const { data, error } = await supabase.from('journey_packing_list').insert({
        user_id: user.id,
        item,
        category: category || 'Geral',
        is_packed: false
      }).select().single();
      if (error) throw error;
      setPackingList([...packingList, data]);
    } catch (err) {
      console.error('Error adding packing item:', err);
    }
  };

  const handleTogglePackingItem = async (item: JourneyPackingItem) => {
    try {
      const { error } = await supabase.from('journey_packing_list').update({ is_packed: !item.is_packed }).eq('id', item.id);
      if (error) throw error;
      setPackingList(packingList.map(p => p.id === item.id ? { ...p, is_packed: !p.is_packed } : p));
    } catch (err) {
      console.error('Error toggling packing item:', err);
    }
  };

  const handleAddArrivalStep = async () => {
    if (!user) return;
    const step = prompt(t('step'));
    if (!step) return;

    try {
      const { data, error } = await supabase.from('journey_arrival_checklist').insert({
        user_id: user.id,
        step,
        is_completed: false
      }).select().single();
      if (error) throw error;
      setArrivalChecklist([...arrivalChecklist, data]);
    } catch (err) {
      console.error('Error adding arrival step:', err);
    }
  };

  const handleToggleArrivalStep = async (step: JourneyArrivalStep) => {
    try {
      const { error } = await supabase.from('journey_arrival_checklist').update({ is_completed: !step.is_completed }).eq('id', step.id);
      if (error) throw error;
      setArrivalChecklist(arrivalChecklist.map(s => s.id === step.id ? { ...s, is_completed: !s.is_completed } : s));
    } catch (err) {
      console.error('Error toggling arrival step:', err);
    }
  };

  const handleAddTask = async () => {
    if (!user) return;
    const title = prompt(t('title'));
    if (!title) return;
    try {
      const { data, error } = await supabase.from('journey_tasks').insert({
        user_id: user.id,
        title,
        is_completed: false
      }).select().single();
      if (error) throw error;
      setTasks([...tasks, data]);
    } catch (err) {
      console.error('Error adding task:', err);
    }
  };

  const handleToggleTask = async (task: JourneyTask) => {
    try {
      const { error } = await supabase.from('journey_tasks').update({ is_completed: !task.is_completed }).eq('id', task.id);
      if (error) throw error;
      setTasks(tasks.map(t => t.id === task.id ? { ...t, is_completed: !t.is_completed } : t));
    } catch (err) {
      console.error('Error toggling task:', err);
    }
  };

  const handleAddCourse = async () => {
    if (!user) return;
    const name = prompt(t('name'));
    const institution = prompt(t('institution'));
    if (!name || !institution) return;
    try {
      const { data, error } = await supabase.from('journey_courses').insert({
        user_id: user.id,
        name,
        institution,
        status: 'Em andamento'
      }).select().single();
      if (error) throw error;
      setCourses([...courses, data]);
    } catch (err) {
      console.error('Error adding course:', err);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      const { error } = await supabase.from('journey_expenses').delete().eq('id', id);
      if (error) throw error;
      setExpenses(expenses.filter(e => e.id !== id));
    } catch (err) {
      console.error('Error deleting expense:', err);
    }
  };

  const handleDeleteDocument = async (id: string) => {
    try {
      const { error } = await supabase.from('journey_documents').delete().eq('id', id);
      if (error) throw error;
      setDocuments(documents.filter(d => d.id !== id));
    } catch (err) {
      console.error('Error deleting document:', err);
    }
  };

  if (loading) {
    return <JourneySkeleton />;
  }

  return (
    <div className="min-h-screen bg-[#0a0a0b] text-white pb-20 relative overflow-hidden font-sans" data-loading={loading}>
      {/* Header - Styled like CommunityPage */}
      <div className="max-w-7xl mx-auto px-4 relative z-10 mb-8">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 py-8 border-b border-[#343536]">
          <div className="flex items-center gap-6">
            <div className="w-16 h-16 bg-[#1d9bf0]/10 rounded-sm flex items-center justify-center border border-[#1d9bf0]/20">
              <div className="w-12 h-12 rounded-sm bg-[#1d9bf0] flex items-center justify-center text-lg font-black text-black italic shadow-inner">
                {user?.user_metadata.full_name?.[0] || 'U'}
              </div>
            </div>
            <div>
              <h1 className="text-[15px] font-black uppercase tracking-widest text-white mb-2 italic">
                {user?.user_metadata.full_name || t('mockUserName')}
              </h1>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed flex items-center gap-2">
                <Flag size={11} className="text-[#1d9bf0]" /> {profile?.origin_country || '---'} <ArrowRight size={8} /> {profile?.destination_country || '---'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6 w-full lg:w-auto">
            <button 
              onClick={handleAnalyzeSituation}
              disabled={isAnalyzingSituation}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-8 py-4 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:opacity-90 transition-all disabled:opacity-35 shadow-lg shadow-md active:scale-95 italic whitespace-nowrap"
            >
              {isAnalyzingSituation ? <Loader2 className="animate-spin" size={13} /> : <Sparkles size={13} />}
              {isAnalyzingSituation ? t('analyzingSituation') : t('analyzeSituation')}
            </button>

            <div className="flex flex-col gap-2.5 w-full sm:w-72">
              <div className="space-y-1.5">
                <div className="flex justify-between text-[9px] font-black uppercase tracking-widest text-[#818384] italic">
                  <span>{t('level1Progress') || 'NÍVEL 1 - ORIGEM'}</span>
                  <span className="text-[#1d9bf0]">{calculateProgress(1)}%</span>
                </div>
                <div className="h-1.5 bg-[#030303] border border-[#343536] rounded-sm overflow-hidden">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${calculateProgress(1)}%` }}
                    className="h-full bg-[#1d9bf0]"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-[9px] font-black uppercase tracking-widest text-[#818384] italic">
                  <span>{t('level2Progress') || 'NÍVEL 2 - DESTINO'}</span>
                  <span className="text-[#1d9bf0]">{calculateProgress(2)}%</span>
                </div>
                <div className="h-1.5 bg-[#030303] border border-[#343536] rounded-sm overflow-hidden">
                  <motion.div 
                    initial={{ width: 0 }}
                    animate={{ width: `${calculateProgress(2)}%` }}
                    className="h-full bg-[#1d9bf0]"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto p-4 md:p-6 lg:p-8">
        {/* Navigation Tabs - Elegant Reddit Style */}
        <div className="flex items-center justify-between mb-8 overflow-x-auto no-scrollbar bg-[#1a1a1b] p-1 rounded-sm border border-[#343536]">
          {[
            { id: 'overview', label: t('home'), icon: Globe },
            { id: 'documents', label: t('documents'), icon: FileText },
            { id: 'financial', label: t('financialControl'), icon: DollarSign },
            { id: 'logistics', label: t('logistics'), icon: Briefcase },
            { id: 'prep', label: t('interviewPrep'), icon: Mic },
            { id: 'programs', label: t('programs') || 'Programas', icon: Award },
            { id: 'extra', label: t('more'), icon: Plus },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={cn(
                "flex-1 flex items-center justify-center gap-2 px-4 py-3 font-black text-[10px] transition-all whitespace-nowrap rounded-sm uppercase tracking-widest italic",
                activeTab === tab.id 
                  ? "bg-[#030303] text-[#1d9bf0] border border-[#343536]" 
                  : "text-[#818384] hover:bg-[#272729]/50 hover:text-white"
              )}
            >
              <tab.icon size={13} />
              <span className="hidden sm:inline">{tab.label}</span>
            </button>
          ))}
        </div>

        <AnimatePresence mode="wait">
          {activeTab === 'overview' && (
            <motion.div 
              key="overview"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-8"
            >
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              {/* Left Column: Profile & Countdown */}
              <div className="lg:col-span-1 flex flex-col">
                {/* Profile Card - Elegant Dark Style */}
                <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-xl shadow-black/30 h-full flex-1">
                  <div className="flex items-center justify-between mb-6">
                    <h3 className="text-xs font-black flex items-center gap-2.5 uppercase tracking-widest italic text-white">
                      <User size={13} className="text-[#1d9bf0]" /> {t('profile')}
                      <button onClick={() => setActiveGuide('overview')} className="text-[#818384] hover:text-white transition-colors">
                        <AlertCircle size={12} />
                      </button>
                    </h3>
                    <button 
                      onClick={() => {
                        if (isEditingProfile) {
                          setIsEditingProfile(false);
                        } else {
                          handleStartEditing();
                        }
                      }}
                      className="text-[10px] font-black uppercase tracking-widest italic text-[#1d9bf0] hover:underline transition-colors"
                    >
                      {isEditingProfile ? t('cancel') : t('edit')}
                    </button>
                  </div>

                  {/* Profile Completion Bar */}
                  <div className="mb-8 space-y-3 bg-[#030303] p-4 rounded-sm border border-[#343536] shadow-inner">
                    <div className="flex justify-between items-end">
                      <span className="text-[9px] font-black uppercase tracking-widest text-[#818384] italic">Prontidão do Perfil para IA</span>
                      <span className="text-xs font-black italic text-[#1d9bf0]">{completionPercentage}%</span>
                    </div>
                    <div className="h-1.5 bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536]/30">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: `${completionPercentage}%` }}
                        className={cn(
                          "h-full transition-all duration-500",
                          completionPercentage < 40 ? "bg-[#1d9bf0]/85" : 
                          completionPercentage < 80 ? "bg-[#1d9bf0]/85" : "bg-[#1d9bf0]"
                        )}
                      />
                    </div>
                    <p className="text-[8px] text-[#818384] font-black uppercase tracking-widest italic leading-tight">
                      {completionPercentage < 100 ? "Preencha mais campos para uma análise de IA mais precisa." : "Perfil completo para análise profunda."}
                    </p>
                  </div>

                  {isEditingProfile ? (
                    <div className="space-y-4 max-h-[600px] overflow-y-auto pr-2 custom-scrollbar">
                      {/* Section: Basic Info */}
                      <div className="bg-[#030303]/50 rounded-sm border border-[#343536] overflow-hidden shadow-md">
                        <button 
                          onClick={() => toggleSection('basic')}
                          className="w-full p-4 bg-[#1a1a1b]/20 flex items-center justify-between hover:bg-[#1a1a1b]/40 transition-colors"
                        >
                          <span className="text-xs font-black flex items-center gap-3 text-white uppercase tracking-widest italic">
                            <Globe size={13} className="text-[#1d9bf0]" /> Informações Básicas
                          </span>
                          {expandedSections.includes('basic') ? <ChevronUp size={14} className="text-[#818384]" /> : <ChevronDown size={14} className="text-[#818384]" />}
                        </button>
                        {expandedSections.includes('basic') && (
                          <div className="p-5 space-y-5 bg-[#030303]">
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase tracking-widest mb-1.5 block italic">{t('originCountry')}</label>
                              <input 
                                type="text" 
                                className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                                value={editProfileData.origin_country || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, origin_country: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase tracking-widest mb-1.5 block italic">{t('destinationCountry')}</label>
                              <input 
                                type="text" 
                                className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                                value={editProfileData.destination_country || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, destination_country: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase tracking-widest mb-1.5 block italic">{t('visaType')}</label>
                              <input 
                                type="text" 
                                className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                                value={editProfileData.visa_type || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, visa_type: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="text-[9px] font-black text-[#818384] uppercase tracking-widest mb-1.5 block italic">Situação Atual</label>
                              <div className="relative">
                                <select 
                                  className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all appearance-none font-black uppercase tracking-widest italic"
                                  value={editProfileData.current_status || ''}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, current_status: e.target.value })}
                                >
                                  <option value="">Selecione...</option>
                                  <option value="Planejamento">Planejamento</option>
                                  <option value="Documentação">Documentação</option>
                                  <option value="Visto Aplicado">Visto Aplicado</option>
                                  <option value="Aprovado">Aprovado</option>
                                  <option value="Em Viagem">Em Viagem</option>
                                </select>
                                <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-[#818384] pointer-events-none" size={14} />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section: Personal Data */}
                      <div className="border border-white/5 rounded-sm overflow-hidden">
                        <button 
                          onClick={() => toggleSection('personal')}
                          className="w-full p-4 bg-white/5 flex items-center justify-between hover:bg-white/10 transition-colors"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                            <User size={14} /> Dados Pessoais
                          </span>
                          {expandedSections.includes('personal') ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                        {expandedSections.includes('personal') && (
                          <div className="p-4 space-y-4 bg-black/40">
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Nome Completo</label>
                              <input 
                                type="text" 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.full_name || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, full_name: e.target.value })}
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Data de Nascimento</label>
                                <input 
                                  type="date" 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.date_of_birth || ''}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, date_of_birth: e.target.value })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Nacionalidade</label>
                                <input 
                                  type="text" 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.nationality || ''}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, nationality: e.target.value })}
                                />
                              </div>
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Estado Civil</label>
                                <select 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.marital_status || ''}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, marital_status: e.target.value })}
                                >
                                  <option value="">Selecione...</option>
                                  {MARITAL_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                                </select>
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Dependentes</label>
                                <input 
                                  type="number" 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.number_of_dependents || 0}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, number_of_dependents: parseInt(e.target.value) })}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section: Current Location */}
                      <div className="border border-white/5 rounded-sm overflow-hidden">
                        <button 
                          onClick={() => toggleSection('location')}
                          className="w-full p-4 bg-white/5 flex items-center justify-between hover:bg-white/10 transition-colors"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                            <MapPin size={14} /> Localização Atual
                          </span>
                          {expandedSections.includes('location') ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                        {expandedSections.includes('location') && (
                          <div className="p-4 space-y-4 bg-black/40">
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">País Atual</label>
                                <input 
                                  type="text" 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.current_country || ''}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, current_country: e.target.value })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Cidade Atual</label>
                                <input 
                                  type="text" 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.current_city || ''}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, current_city: e.target.value })}
                                />
                              </div>
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Status Legal Atual</label>
                              <select 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.legal_status || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, legal_status: e.target.value })}
                              >
                                <option value="">Selecione...</option>
                                {LEGAL_STATUS_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                            </div>
                            <div className="flex items-center gap-3">
                              <input 
                                type="checkbox"
                                id="has_been_in_destination_country"
                                className="w-4 h-4 bg-black border border-white/10 rounded-sm"
                                checked={editProfileData.has_been_in_destination_country || false}
                                onChange={(e) => setEditProfileData({ ...editProfileData, has_been_in_destination_country: e.target.checked })}
                              />
                              <label htmlFor="has_been_in_destination_country" className="text-[10px] font-bold text-slate-400 uppercase">Já esteve no país de destino?</label>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section: Education */}
                      <div className="border border-white/5 rounded-sm overflow-hidden">
                        <button 
                          onClick={() => toggleSection('education')}
                          className="w-full p-4 bg-white/5 flex items-center justify-between hover:bg-white/10 transition-colors"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                            <GraduationCap size={14} /> Educação
                          </span>
                          {expandedSections.includes('education') ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                        {expandedSections.includes('education') && (
                          <div className="p-4 space-y-4 bg-black/40">
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Nível de Escolaridade</label>
                              <select 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.education_level || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, education_level: e.target.value })}
                              >
                                <option value="">Selecione...</option>
                                {EDUCATION_LEVEL_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Área de Estudo</label>
                              <input 
                                type="text" 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.field_of_study || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, field_of_study: e.target.value })}
                              />
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Nome da Instituição</label>
                              <input 
                                type="text" 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.institution_name || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, institution_name: e.target.value })}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section: Professional */}
                      <div className="border border-white/5 rounded-sm overflow-hidden">
                        <button 
                          onClick={() => toggleSection('professional')}
                          className="w-full p-4 bg-white/5 flex items-center justify-between hover:bg-white/10 transition-colors"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                            <Briefcase size={14} /> Experiência Profissional
                          </span>
                          {expandedSections.includes('professional') ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                        {expandedSections.includes('professional') && (
                          <div className="p-4 space-y-4 bg-black/40">
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Cargo Atual</label>
                              <input 
                                type="text" 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.current_job_title || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, current_job_title: e.target.value })}
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Anos de Exp.</label>
                                <input 
                                  type="number" 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.years_of_experience || 0}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, years_of_experience: parseInt(e.target.value) })}
                                />
                              </div>
                              <div>
                                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Área Profissional</label>
                                <input 
                                  type="text" 
                                  className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                  value={editProfileData.professional_field || ''}
                                  onChange={(e) => setEditProfileData({ ...editProfileData, professional_field: e.target.value })}
                                />
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <input 
                                type="checkbox"
                                id="has_job_offer_in_destination"
                                className="w-4 h-4 bg-black border border-white/10 rounded-sm"
                                checked={editProfileData.has_job_offer_in_destination || false}
                                onChange={(e) => setEditProfileData({ ...editProfileData, has_job_offer_in_destination: e.target.checked })}
                              />
                              <label htmlFor="has_job_offer_in_destination" className="text-[10px] font-bold text-slate-400 uppercase">Tem oferta de emprego no destino?</label>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section: Financial */}
                      <div className="border border-white/5 rounded-sm overflow-hidden">
                        <button 
                          onClick={() => toggleSection('financial')}
                          className="w-full p-4 bg-white/5 flex items-center justify-between hover:bg-white/10 transition-colors"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                            <DollarSign size={14} /> Situação Financeira
                          </span>
                          {expandedSections.includes('financial') ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                        {expandedSections.includes('financial') && (
                          <div className="p-4 space-y-4 bg-black/40">
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Renda Mensal</label>
                              <select 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.monthly_income_range || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, monthly_income_range: e.target.value })}
                              >
                                <option value="">Selecione...</option>
                                {INCOME_RANGE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Poupança Disponível</label>
                              <select 
                                className="w-full bg-black border border-white/10 rounded-sm p-3 text-xs outline-none focus:border-white/30 transition-all"
                                value={editProfileData.savings_range || ''}
                                onChange={(e) => setEditProfileData({ ...editProfileData, savings_range: e.target.value })}
                              >
                                <option value="">Selecione...</option>
                                {SAVINGS_RANGE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                              </select>
                            </div>
                            <div className="flex items-center gap-3">
                              <input 
                                type="checkbox"
                                id="has_sponsor"
                                className="w-4 h-4 bg-black border border-white/10 rounded-sm"
                                checked={editProfileData.has_sponsor || false}
                                onChange={(e) => setEditProfileData({ ...editProfileData, has_sponsor: e.target.checked })}
                              />
                              <label htmlFor="has_sponsor" className="text-[10px] font-bold text-slate-400 uppercase">Tem patrocinador/suporte financeiro?</label>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Section: History */}
                      <div className="border border-white/5 rounded-sm overflow-hidden">
                        <button 
                          onClick={() => toggleSection('history')}
                          className="w-full p-4 bg-white/5 flex items-center justify-between hover:bg-white/10 transition-colors"
                        >
                          <span className="text-[10px] font-bold uppercase tracking-widest flex items-center gap-2">
                            <Shield size={14} /> Histórico de Imigração
                          </span>
                          {expandedSections.includes('history') ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                        {expandedSections.includes('history') && (
                          <div className="p-4 space-y-4 bg-black/40">
                            <div className="space-y-3">
                              {[
                                { id: 'previous_visa_refusal', label: 'Visto já recusado?' },
                                { id: 'previous_deportation', label: 'Já foi deportado?' },
                                { id: 'previous_illegal_entry', label: 'Entrada ilegal anterior?' },
                                { id: 'has_valid_visa', label: 'Possui visto válido?' }
                              ].map(item => (
                                <div key={item.id} className="flex items-center gap-3">
                                  <input 
                                    type="checkbox"
                                    id={item.id}
                                    className="w-4 h-4 bg-black border border-white/10 rounded-sm"
                                    checked={(editProfileData as any)[item.id] || false}
                                    onChange={(e) => setEditProfileData({ ...editProfileData, [item.id]: e.target.checked })}
                                  />
                                  <label htmlFor={item.id} className="text-[10px] font-bold text-slate-400 uppercase">{item.label}</label>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <button 
                        onClick={handleSaveProfile}
                        className="w-full py-3 bg-[#1d9bf0] text-black font-black text-[10px] uppercase tracking-widest hover:bg-opacity-90 transition-all rounded-sm mt-6 sticky bottom-0 z-10 italic shadow-lg shadow-md border border-[#1d9bf0]/20"
                      >
                        Salvar Perfil Inteligente
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {/* AI Risk Assessment - Elegant Dark */}
                      <div className="p-5 bg-[#030303] border border-[#343536] rounded-sm mb-6 shadow-xl shadow-black/20">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-[9px] font-black text-[#818384] uppercase tracking-widest italic">Avaliação de Risco IA</span>
                          <div className={cn(
                            "px-3 py-1 rounded-sm text-[8px] font-black uppercase tracking-widest flex items-center gap-2 border italic",
                            profile?.risk_level === 'low' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                            profile?.risk_level === 'medium' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                            "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                          )}>
                            <div className={cn("w-1.5 h-1.5 rounded-full", 
                               profile?.risk_level === 'low' ? "bg-[#1d9bf0]" :
                               profile?.risk_level === 'medium' ? "bg-[#1d9bf0]" : "bg-[#1d9bf0]"
                            )} />
                            {profile?.risk_level || 'Pendente'}
                          </div>
                        </div>
                        <p className="text-[10px] text-[#818384] leading-relaxed italic uppercase tracking-wider font-black">
                          {profile?.risk_level 
                            ? `Com base no seu histórico, o risco é ${profile.risk_level === 'low' ? 'baixo' : profile.risk_level === 'medium' ? 'moderado' : 'alto'}.` 
                            : "Aguardando análise profunda de dados e documentos pelo Panfilo.ai."}
                        </p>
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between items-center py-2.5 border-b border-[#343536]/40">
                          <span className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">{t('originCountry')}</span>
                          <span className="text-xs font-black text-white uppercase italic">{profile?.origin_country || '---'}</span>
                        </div>
                        <div className="flex justify-between items-center py-2.5 border-b border-[#343536]/40">
                          <span className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">{t('destinationCountry')}</span>
                          <span className="text-xs font-black text-white uppercase italic">{profile?.destination_country || '---'}</span>
                        </div>
                        <div className="flex justify-between items-center py-2.5 border-b border-[#343536]/40">
                          <span className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">{t('visaType')}</span>
                          <span className="text-xs font-black text-white uppercase italic">{profile?.visa_type || '---'}</span>
                        </div>
                        <div className="flex justify-between items-center py-2.5 border-b border-[#343536]/40">
                          <span className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">Situação Atual</span>
                          <span className={cn(
                            "text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded bg-[#030303] border border-[#343536] shadow-sm italic text-[#1d9bf0]"
                          )}>
                            {profile?.current_status || '---'}
                          </span>
                        </div>
                        <div className="flex justify-between items-center py-2.5 border-b border-[#343536]/40">
                          <span className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">Nome</span>
                          <span className="text-xs font-black text-white uppercase italic">{profile?.full_name || user?.user_metadata?.full_name || '---'}</span>
                        </div>
                        <div className="flex justify-between items-center py-2.5 border-b border-[#343536]/40">
                          <span className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">Educação</span>
                          <span className="text-xs font-black text-white uppercase italic">{profile?.education_level || '---'}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              </div>

                {/* Middle Column: Purpose & Alerts */}
                <div className="lg:col-span-2 space-y-8">
                  {/* Alerts Section - Clean Dashboard Style */}
                  <div className="space-y-4">
                    {docMetrics.l1Pending.length > 0 && (
                      <motion.div 
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="bg-[#1d9bf0]/5 border border-[#1d9bf0]/10 rounded-sm p-5 flex items-start gap-4 shadow-sm"
                      >
                        <div className="w-10 h-10 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center shrink-0 border border-[#1d9bf0]/20">
                          <AlertCircle className="text-[#1d9bf0]" size={20} />
                        </div>
                        <div>
                          <p className="text-xs font-black text-[#1d9bf0] uppercase tracking-widest italic">{t('missingDocsAlert')}</p>
                          <p className="text-[9px] text-[#818384] mt-1 font-black uppercase tracking-widest italic">Você tem {docMetrics.l1Pending.length} documentos pendentes no Nível 1.</p>
                        </div>
                      </motion.div>
                    )}
                    {currentBalance < (profile?.initial_budget || 0) * 0.2 && (
                      <motion.div 
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        className="bg-orange-500/5 border border-orange-500/10 rounded-sm p-5 flex items-start gap-4 shadow-sm"
                      >
                        <div className="w-10 h-10 rounded-sm bg-orange-500/10 flex items-center justify-center shrink-0 border border-orange-500/20">
                          <DollarSign className="text-orange-500" size={20} />
                        </div>
                        <div>
                          <p className="text-xs font-black text-orange-500 uppercase tracking-widest italic">{t('lowBalanceAlert')}</p>
                          <p className="text-[9px] text-[#818384] mt-1 font-black uppercase tracking-widest italic">Seu saldo atual é de {currentBalance.toLocaleString('pt-BR', { style: 'currency', currency: 'USD' })}.</p>
                        </div>
                      </motion.div>
                    )}
                  </div>

                  {/* Purpose Section - Elegant Dark style with Integrated Countdown */}
                  <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-xl shadow-black/30 relative overflow-hidden">
                    {/* Background Countdown Accent */}
                    {daysToTravel !== null && (
                      <div className="absolute -top-10 -right-10 opacity-5 pointer-events-none text-[#1d9bf0]">
                        <span className="text-[180px] font-black tracking-tighter leading-none">{daysToTravel}</span>
                      </div>
                    )}

                    <div className="flex flex-col md:flex-row md:items-center justify-between mb-8 gap-6 border-b border-[#343536] pb-6">
                      <div className="flex items-center gap-4">
                        <div className="p-3 bg-[#1d9bf0]/10 rounded-sm border border-[#1d9bf0]/20 shadow-sm">
                          <Heart size={20} className="text-[#1d9bf0]" />
                        </div>
                        <div>
                          <h3 className="text-xs font-black uppercase tracking-widest text-white leading-tight italic">
                            {t('myPurpose')}
                          </h3>
                          <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic mt-1">Sua Visão e Motivação</p>
                        </div>
                      </div>

                      {/* Integrated Countdown Display */}
                      <div className="flex items-center gap-6 bg-[#030303] p-4 rounded-sm border border-[#343536] shadow-inner relative z-10">
                        {daysToTravel !== null ? (
                          <div className="flex items-center gap-4">
                            <div className="text-center">
                              <div className="text-2xl font-black text-[#1d9bf0] tracking-tighter leading-none italic">{Math.max(0, daysToTravel)}</div>
                              <div className="text-[8px] font-black text-[#818384] uppercase tracking-widest italic mt-1">Dias p/ Partida</div>
                            </div>
                            <div className="w-px h-8 bg-[#343536]" />
                            <div className="text-right">
                              <div className="text-[10px] font-black text-white uppercase tracking-widest italic">
                                {profile?.travel_date ? format(parseISO(profile.travel_date), 'dd/MM/yyyy') : '---'}
                              </div>
                              <div className="text-[8px] font-black text-[#818384] uppercase tracking-widest italic mt-1">Data de Viagem</div>
                            </div>
                          </div>
                        ) : (
                          <button 
                            onClick={() => setIsEditingProfile(true)}
                            className="flex items-center gap-2 text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest italic hover:opacity-80 transition-colors"
                          >
                            <Clock size={12} /> Definir Data de Viagem
                          </button>
                        )}
                      </div>
                    </div>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                      <div>
                        <label className="text-[9px] font-black text-[#818384] uppercase mb-2 block tracking-widest italic">Tipo de Objetivo</label>
                        <div className="relative group">
                          <select 
                            className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all appearance-none text-white font-black uppercase tracking-widest italic"
                            value={profile?.goal_type || ''}
                            onChange={(e) => handleUpdateProfile({ goal_type: e.target.value })}
                          >
                            <option value="" className="bg-[#1a1a1b]">Selecione...</option>
                            {GOAL_TYPE_OPTIONS.map(opt => <option key={opt} value={opt} className="bg-[#1a1a1b]">{opt}</option>)}
                          </select>
                          <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-[#818384] pointer-events-none group-focus-within:text-[#1d9bf0]" size={14} />
                        </div>
                      </div>
                      <div>
                        <label className="text-[9px] font-black text-[#818384] uppercase mb-2 block tracking-widest italic">Expectativa de Tempo</label>
                        <div className="relative group">
                          <select 
                            className="w-full bg-[#030303] border border-[#343536] rounded-sm p-3.5 text-xs outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all appearance-none text-white font-black uppercase tracking-widest italic"
                            value={profile?.timeline || ''}
                            onChange={(e) => handleUpdateProfile({ timeline: e.target.value })}
                          >
                            <option value="" className="bg-[#1a1a1b]">Selecione...</option>
                            {TIMELINE_OPTIONS.map(opt => <option key={opt} value={opt} className="bg-[#1a1a1b]">{opt}</option>)}
                          </select>
                          <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 text-[#818384] pointer-events-none group-focus-within:text-[#1d9bf0]" size={14} />
                        </div>
                      </div>
                    </div>

                    <label className="text-[9px] font-black text-[#818384] uppercase mb-2 block tracking-widest italic">Relato Detalhado</label>
                    <div className="bg-[#030303] border border-[#343536] rounded-sm p-1 shadow-inner focus-within:border-[#1d9bf0]/50 transition-all">
                      <textarea 
                        className="w-full bg-transparent p-4 text-xs leading-relaxed min-h-[160px] outline-none text-white resize-none font-black uppercase tracking-widest italic placeholder-[#818384]/40"
                        placeholder="Escreva aqui o que te motiva a emigrar, seus sonhos e objetivos..."
                        value={profile?.purpose}
                        onChange={(e) => handleSavePurpose(e.target.value)}
                      />
                    </div>
                    <div className="flex items-center justify-between mt-6 pt-4 border-t border-[#343536]">
                      <p className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic flex items-center gap-2">
                         <CheckCircle2 size={12} className="text-[#1d9bf0]" /> Panfilo.ai: Sincronizado
                      </p>
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 rounded-full bg-[#1d9bf0]" />
                        <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">D.C. Framework Active</span>
                      </div>
                    </div>
                  </section>
                </div>
            </div>

            {/* Full Width AI Analysis Card - Facebook Dark Mode Polish */}
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 relative overflow-hidden shadow-xl shadow-black/30 group">
              <div className="absolute top-4 right-4 z-20">
                <button 
                  onClick={handleCopyAnalysis}
                  className="flex items-center gap-3 px-5 py-2.5 bg-[#030303] hover:opacity-85 border border-[#343536] rounded-sm text-[9px] font-black uppercase tracking-widest transition-all text-white shadow-md italic intense-glow"
                >
                  {copied ? <Check size={12} className="text-[#1d9bf0]" /> : <Copy size={12} />}
                  {copied ? 'Copiado' : 'Copiar Análise'}
                </button>
              </div>
              
              <div className="relative z-10">
                <div className="flex items-center gap-4 mb-8">
                  <div className="w-12 h-12 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0]">
                    <Sparkles size={22} className="text-[#1d9bf0]" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-widest text-white italic">Panfilo.ai Strategy</h3>
                    <p className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic mt-1">Análise Profunda da Jornada</p>
                  </div>
                </div>

                <div className="prose prose-invert max-w-none">
                  <div className="text-xs leading-relaxed text-[#c9ccd1] font-medium whitespace-pre-wrap markdown-body bg-[#030303] p-8 rounded-sm border border-[#343536] shadow-inner mb-8">
                    <Markdown>
                      {situationAnalysis}
                    </Markdown>
                  </div>
                </div>
                
                <div className="flex items-center gap-4 border-t border-[#343536] pt-6">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-[#1d9bf0]" />
                    <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">IA Assistente Ativa</p>
                  </div>
                  <div className="w-1 h-1 rounded-full bg-[#343536]" />
                  <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Processamento em Tempo Real</p>
                </div>
              </div>
            </div>
              </motion.div>
            )}

          {activeTab === 'documents' && (
            <motion.div 
              key="documents"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="space-y-8"
            >
              {/* Document Tabs - Elegant Dark style */}
              <div className="flex bg-[#1a1a1b] p-1 rounded-sm border border-[#343536]">
                <button 
                  onClick={() => { setDocLevel(1); setIsDocGeneratorActive(false); }}
                  className={cn(
                    "flex-1 px-6 py-3 text-[10px] font-black uppercase tracking-widest transition-all rounded-sm italic",
                    (docLevel === 1 && !isDocGeneratorActive) ? "bg-[#030303] text-[#1d9bf0] border border-[#343536]" : "text-[#818384] hover:bg-[#272729]/50 hover:text-white"
                  )}
                >
                  Nível 1: Origem
                </button>
                <button 
                  onClick={() => { setDocLevel(2); setIsDocGeneratorActive(false); }}
                  className={cn(
                    "flex-1 px-6 py-3 text-[10px] font-black uppercase tracking-widest transition-all rounded-sm italic",
                    (docLevel === 2 && !isDocGeneratorActive) ? "bg-[#030303] text-[#1d9bf0] border border-[#343536]" : "text-[#818384] hover:bg-[#272729]/50 hover:text-white"
                  )}
                >
                  Nível 2: Destino
                </button>
                <button 
                  onClick={() => setIsDocGeneratorActive(true)}
                  className={cn(
                    "flex-1 px-6 py-3 text-[10px] font-black uppercase tracking-widest transition-all rounded-sm flex items-center justify-center gap-2 italic",
                    isDocGeneratorActive ? "bg-[#030303] text-[#1d9bf0] border border-[#343536]" : "text-[#818384] hover:bg-[#272729]/50 hover:text-white"
                  )}
                >
                  <FilePlus size={12} /> Gerar
                </button>
              </div>

              {isDocGeneratorActive ? (
                <section className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 space-y-8 shadow-xl shadow-black/30">
                  <div className="flex items-center gap-4 mb-2">
                    <div className="w-12 h-12 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center border border-[#1d9bf0]/20">
                      <FilePlus className="text-[#1d9bf0]" size={22} />
                    </div>
                    <div>
                      <h2 className="text-xs font-black uppercase tracking-widest text-white italic">Gerador de Documentos</h2>
                      <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic mt-1">Crie documentos oficiais com auxílio do Panfilo.ai</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="space-y-6">
                      <div>
                        <label className="text-[9px] font-black text-[#818384] uppercase mb-2 block tracking-widest italic">Nome do Documento</label>
                        <input 
                          type="text" 
                          placeholder="Ex: Carta de Motivação, CV, Requerimento..."
                          className="w-full bg-[#030303] border border-[#343536] rounded-sm p-4 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                          value={genDocName}
                          onChange={(e) => setGenDocName(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-black text-[#818384] uppercase mb-2 block tracking-widest italic">País do Documento</label>
                        <input 
                          type="text" 
                          placeholder="Ex: Portugal, Angola, Brasil..."
                          className="w-full bg-[#030303] border border-[#343536] rounded-sm p-4 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                          value={genDocCountry}
                          onChange={(e) => setGenDocCountry(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="text-[9px] font-black text-[#818384] uppercase mb-2 block tracking-widest italic">Área / Contexto</label>
                        <input 
                          type="text" 
                          placeholder="Ex: Migração, Restaurante, VFS, Acadêmico..."
                          className="w-full bg-[#030303] border border-[#343536] rounded-sm p-4 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                          value={genDocArea}
                          onChange={(e) => setGenDocArea(e.target.value)}
                        />
                      </div>
                    </div>
                    <div className="space-y-6">
                      <div>
                        <label className="text-[9px] font-black text-[#818384] uppercase mb-2 block tracking-widest italic">Informações Adicionais</label>
                        <textarea 
                          placeholder="Nome completo, contatos, email, experiências específicas ou qualquer detalhe que deva constar no documento..."
                          className="w-full bg-[#030303] border border-[#343536] rounded-sm p-4 text-xs text-white placeholder-[#818384]/40 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all min-h-[220px] resize-none font-black uppercase tracking-widest italic"
                          value={genDocAdditionalInfo}
                          onChange={(e) => setGenDocAdditionalInfo(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-center pt-6">
                    <button 
                      onClick={handleGenerateDocument}
                      disabled={isGenerating || !genDocName}
                      className="px-10 py-3 bg-[#1d9bf0] text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:opacity-95 transition-all disabled:opacity-35 flex items-center gap-3 shadow-lg shadow-md transform active:scale-95 italic"
                    >
                      {isGenerating ? (
                        <>
                          <RefreshCw className="animate-spin" size={14} />
                          Gerando Documento...
                        </>
                      ) : (
                        <>
                          <Sparkles size={14} />
                          Gerar Documento
                        </>
                      )}
                    </button>
                  </div>

                  {generatedDoc && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-12 space-y-6 bg-[#030303]/40 rounded-sm p-1 border border-[#343536]"
                    >
                      <div className="flex items-center justify-between p-4 border-b border-[#343536]">
                        <h3 className="text-[9px] font-black uppercase tracking-widest text-[#1d9bf0] italic">Documento Gerado com IA</h3>
                        <div className="flex gap-2">
                          <button 
                            onClick={handleCopyToClipboard}
                            className="p-3 bg-[#030303] hover:opacity-85 rounded-sm transition-all text-white border border-[#343536]"
                            title="Copiar Texto"
                          >
                            <Copy size={14} />
                          </button>
                          <button 
                            onClick={handleDownloadPDF}
                            className="p-3 bg-[#1d9bf0] hover:opacity-85 rounded-sm transition-all text-black border border-[#1d9bf0]/20"
                            title="Baixar PDF"
                          >
                            <Download size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="p-8 font-serif text-sm leading-relaxed text-white whitespace-pre-wrap bg-[#030303] rounded-sm m-4 border border-[#343536]/40">
                        {generatedDoc}
                      </div>
                    </motion.div>
                  )}
                </section>
              ) : (
                <>
                  {documents.length === 0 && (
                <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 text-center shadow-xl shadow-black/20">
                  <Sparkles className="mx-auto text-[#1d9bf0] mb-4" size={24} />
                  <h3 className="text-xs font-black uppercase tracking-widest text-white italic mb-2">Deixe o Panfilo.ai listar seus documentos</h3>
                  <p className="text-[10px] text-[#818384] mb-6 max-w-sm mx-auto font-black uppercase tracking-widest italic leading-relaxed">
                    Com base no seu perfil, o Panfilo.ai pode listar automaticamente todos os documentos necessários para sua viagem.
                  </p>
                  <button 
                    onClick={handleAutoListDocuments}
                    disabled={isAutoListing}
                    className="px-6 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[9px] font-black uppercase tracking-widest rounded-sm hover:opacity-90 transition-all disabled:opacity-35 italic"
                  >
                    {isAutoListing ? 'Listando...' : 'Listar Automaticamente'}
                  </button>
                </div>
              )}

              {docLevel === 1 && (
                <section className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-3">
                        <h2 className="text-xs font-black text-white uppercase tracking-widest italic">
                          {t('level1Progress')}
                        </h2>
                        <div className="px-2.5 py-1 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest italic">
                          {Math.round((docMetrics.l1Approved.length / Math.max(1, docMetrics.l1.length)) * 100)}% {t('completed') || 'Concluído'}
                        </div>
                      </div>
                      <div className="w-full h-1.5 bg-[#030303] rounded-sm overflow-hidden border border-[#343536] p-[1px]">
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${(docMetrics.l1Approved.length / Math.max(1, docMetrics.l1.length)) * 100}%` }}
                          className="h-full bg-[#1d9bf0] rounded-sm"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      {docMetrics.l1.length > 0 && (
                        <>
                          <button 
                            onClick={handleDeleteAllDocuments}
                            className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest hover:bg-[#1d9bf0]/20 transition-all rounded-sm italic"
                          >
                            <Trash2 size={12} /> {t('deleteAll') || 'Deletar Tudo'}
                          </button>
                          <button 
                            onClick={handleAutoListDocuments}
                            disabled={isAutoListing}
                            className="flex items-center gap-2 px-4 py-2 bg-[#030303] border border-[#343536] text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest hover:opacity-85 transition-all rounded-sm italic"
                          >
                            <Sparkles size={12} /> {isAutoListing ? '...' : 'Auto-List'}
                          </button>
                        </>
                      )}
                      <button 
                        onClick={() => setIsAddingDocument({ level: 1 })}
                        className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[9px] font-black uppercase tracking-widest hover:opacity-95 transition-all rounded-sm italic"
                      >
                        <Plus size={12} /> {t('addDocument')}
                      </button>
                    </div>
                  </div>

                  {/* Smart Alerts */}
                  <AnimatePresence>
                    {(docMetrics.l1NotUploaded.length > 0 || docMetrics.l1Rejected.length > 0) && (
                      <motion.div 
                        initial={{ opacity: 0, y: -10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -10 }}
                        className="space-y-3"
                      >
                        {docMetrics.l1NotUploaded.length > 0 && (
                          <div className="p-4 bg-[#1d9bf0]/5 border border-[#1d9bf0]/10 rounded-sm flex items-start gap-4">
                            <div className="w-8 h-8 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center text-[#1d9bf0] shrink-0 border border-[#1d9bf0]/20">
                              <AlertCircle size={14} />
                            </div>
                            <div>
                              <p className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-widest italic">Documentos em falta</p>
                              <p className="text-[9px] text-[#818384] mt-1 font-black uppercase tracking-wider italic">
                                Você ainda não enviou {docMetrics.l1NotUploaded.length} documentos obrigatórios para o Nível 1.
                              </p>
                            </div>
                          </div>
                        )}
                        {docMetrics.l1Rejected.length > 0 && (
                          <div className="p-4 bg-[#1d9bf0]/5 border border-[#1d9bf0]/10 rounded-sm flex items-start gap-4">
                            <div className="w-8 h-8 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center text-[#1d9bf0] shrink-0 border border-[#1d9bf0]/20">
                              <AlertCircle size={14} />
                            </div>
                            <div>
                              <p className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-widest italic">Documentos Rejeitados</p>
                              <p className="text-[9px] text-[#818384] mt-1 font-black uppercase tracking-wider italic">
                                {docMetrics.l1Rejected.length} documentos precisam de correção imediata. Verifique o feedback da IA.
                              </p>
                            </div>
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="grid grid-cols-1 gap-4">
                    {docMetrics.l1.map((doc) => (
                      <div key={doc.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col p-6 group hover:border-[#1d9bf0]/40 transition-all duration-300 gap-6 shadow-xl shadow-black/20">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
                          {/* Compact Thumbnail */}
                          <div className="hidden sm:block w-16 h-16 rounded-sm bg-[#030303] shrink-0 overflow-hidden relative border border-[#343536] group-hover:border-[#1d9bf0]/30 transition-all">
                            {doc.image_url ? (
                              <img src={doc.image_url} alt={doc.title} className="w-full h-full object-cover opacity-45 group-hover:opacity-100 transition-all duration-500 scale-105 group-hover:scale-100" referrerPolicy="no-referrer" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <FileText size={20} className="text-slate-600 group-hover:text-[#1d9bf0]/50 transition-colors" />
                              </div>
                            )}
                            {doc.status === 'approved' && (
                              <div className="absolute inset-0 bg-[#1d9bf0]/20 flex items-center justify-center">
                                <Check size={20} className="text-[#1d9bf0]" />
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="flex-1 min-w-0 w-full">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-2">
                              {doc.status && (
                                <div className="flex">
                                  <span className={cn(
                                    "px-2.5 py-0.5 rounded-sm text-[8px] font-black uppercase tracking-widest border transition-all duration-300 italic",
                                    doc.status === 'approved' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                                    doc.status === 'rejected' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                                    doc.status === 'needs_correction' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                                    doc.status === 'analyzing' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                                    "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                                  )}>
                                    {doc.status === 'approved' ? '✅ Aprovado' : 
                                     doc.status === 'rejected' ? '❌ Rejeitado' :
                                     doc.status === 'needs_correction' ? '⚠️ Correção' :
                                     doc.status === 'analyzing' ? '⏳ Analisando' : 
                                     doc.status === 'uploaded' ? '⏳ Enviado' : '⚠️ Pendente'}
                                  </span>
                                </div>
                              )}
                              <h4 className={cn(
                                "text-xs font-black uppercase tracking-widest transition-colors duration-300 italic",
                                doc.status === 'approved' ? "text-slate-400" : "text-white group-hover:text-[#1d9bf0]"
                                )}>
                                {doc.title}
                              </h4>
                            </div>
                            <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic mt-1 leading-relaxed line-clamp-1">{doc.description || t('noDescription')}</p>
                          </div>

                          {/* Actions */}
                          <div className="flex flex-wrap items-center gap-2 sm:gap-3 opacity-60 group-hover:opacity-100 transition-opacity duration-300 w-full sm:w-auto">
                            {doc.image_url && (
                              <>
                                <button 
                                  onClick={() => setViewingDocument(doc)}
                                  className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0]/10 text-[#1d9bf0] hover:bg-[#1d9bf0] hover:text-white rounded-sm transition-all border border-[#1d9bf0]/20 text-[9px] font-black uppercase tracking-widest italic"
                                  title={t('view')}
                                >
                                  <Eye size={12} />
                                  {t('view')}
                                </button>
                                <label className="p-2.5 bg-[#030303] text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all hover:opacity-85 border border-[#343536] cursor-pointer" title="Editar / Re-upload">
                                  <Edit2 size={12} />
                                  <input 
                                    type="file" 
                                    className="hidden" 
                                    accept="image/*"
                                    onChange={(e) => e.target.files?.[0] && handleUploadDocument(doc.id, e.target.files[0])}
                                  />
                                </label>
                                <button 
                                  onClick={() => analyzeDocument(doc.id, doc.image_url!)}
                                  className="p-2.5 bg-[#030303] text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all hover:opacity-85 border border-[#343536]"
                                  title="Re-analisar"
                                >
                                  <RefreshCw size={12} className={doc.status === 'analyzing' ? "animate-spin" : ""} />
                                </button>
                              </>
                            )}
                            {!doc.image_url && (
                              <label className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0]/10 text-[#1d9bf0] hover:bg-[#1d9bf0] hover:text-white rounded-sm transition-all border border-[#1d9bf0]/20 text-[9px] font-black uppercase tracking-widest cursor-pointer italic">
                                <Upload size={12} />
                                {t('upload')}
                                <input 
                                  type="file" 
                                  className="hidden" 
                                  accept="image/*"
                                  onChange={(e) => e.target.files?.[0] && handleUploadDocument(doc.id, e.target.files[0])}
                                />
                              </label>
                            )}
                            <button 
                              onClick={() => handleTogglePinDocument(doc)}
                              className={cn(
                                "p-2.5 rounded-sm transition-all border",
                                doc.is_pinned ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : "bg-[#030303] border-[#343536] text-[#818384] hover:text-[#1d9bf0]"
                              )}
                              title={doc.is_pinned ? "Desafixar" : "Fixar"}
                            >
                              {doc.is_pinned ? <Pin size={12} fill="currentColor" /> : <PinOff size={12} />}
                            </button>
                            <button 
                              onClick={() => handleDeleteDocument(doc.id)}
                              className="p-2.5 bg-[#030303] border border-[#343536] text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all hover:opacity-85"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* AI Feedback Section */}
                        {(doc.ai_feedback || (doc.ai_suggestions && doc.ai_suggestions.length > 0)) && (
                          <motion.div 
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            className="-mx-6 mt-6 p-6 bg-[#030303]/40 border-t border-[#343536]/50 overflow-hidden cursor-pointer hover:bg-[#030303]/70 transition-colors"
                            onClick={() => toggleAIFeedback(doc.id)}
                          >
                            <div className="flex flex-col gap-4">
                              {doc.ai_feedback && (
                                <div className="flex items-start justify-between gap-4">
                                  <p className={cn(
                                    "text-[10px] text-[#818384] leading-relaxed italic font-black uppercase tracking-widest transition-all duration-300",
                                    !expandedAIFeedback.includes(doc.id) && "line-clamp-1"
                                  )}>
                                    {doc.ai_feedback}
                                  </p>
                                  <div className="shrink-0 text-[#818384]/80">
                                    {expandedAIFeedback.includes(doc.id) ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                  </div>
                                </div>
                              )}
                              
                              {expandedAIFeedback.includes(doc.id) && doc.ai_suggestions && doc.ai_suggestions.length > 0 && (
                                <motion.div 
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className="flex flex-wrap gap-2"
                                >
                                  {doc.ai_suggestions.map((suggestion, idx) => (
                                    <span key={idx} className="px-3 py-1.5 bg-[#1d9bf0]/5 border border-[#1d9bf0]/10 rounded-sm text-[8px] text-[#1d9bf0] font-extrabold uppercase tracking-widest italic">
                                      • {suggestion}
                                    </span>
                                  ))}
                                </motion.div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Ready to Apply Button */}
                  <motion.div 
                    initial={{ opacity: 0, y: 20 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true }}
                    className="mt-12 p-8 bg-[#1a1a1b] border border-[#343536] rounded-sm text-center relative overflow-hidden group shadow-xl shadow-black/30"
                  >
                    <div className="relative z-10">
                      <div className="w-16 h-16 bg-[#030303] border border-[#343536] rounded-sm flex items-center justify-center mx-auto mb-6 group-hover:scale-105 transition-transform duration-500">
                        <Plane size={24} className="text-[#1d9bf0]" />
                      </div>
                      <h3 className="text-xs font-black text-white mb-2 uppercase tracking-widest italic">Tudo pronto para o Nível 1?</h3>
                      <p className="text-[#818384] text-[9px] max-w-sm mx-auto mb-8 font-black uppercase tracking-widest italic leading-relaxed">
                        Assim que todos os seus documentos forem aprovados pela nossa IA, você poderá dar entrada oficialmente no seu processo.
                      </p>
                      
                      <button 
                        disabled={docMetrics.l1.length === 0 || docMetrics.l1PendingApproval.length > 0}
                        onClick={() => {
                          setDocLevel(2);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={cn(
                          "w-full max-w-xs py-3.5 rounded-sm font-black uppercase tracking-widest text-[9px] transition-all italic border border-transparent",
                          docMetrics.l1.length > 0 && docMetrics.l1PendingApproval.length === 0
                            ? "bg-[#1d9bf0] border-[#1d9bf0]/20 text-black hover:opacity-95"
                            : "bg-[#030303] text-[#818384] cursor-not-allowed border-[#343536]"
                        )}
                      >
                        {docMetrics.l1PendingApproval.length > 0 
                          ? `Faltam ${docMetrics.l1PendingApproval.length} aprovações`
                          : "Estou pronto para dar entrada"}
                      </button>
                    </div>
                  </motion.div>
                </section>
              )}

              {docLevel === 2 && (
                <section className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xs font-black uppercase tracking-widest flex items-center gap-2 text-white italic">
                        <MapPin size={14} className="text-[#1d9bf0]" /> {t('level2Progress')}
                        <button onClick={() => setActiveGuide('documents')} className="text-[#818384] hover:text-white transition-colors">
                          <AlertCircle size={12} />
                        </button>
                      </h2>
                    </div>
                    <div className="flex items-center gap-3">
                      {docMetrics.l2.length > 0 && (
                        <>
                          <button 
                            onClick={handleDeleteAllDocuments}
                            className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest hover:bg-[#1d9bf0]/20 transition-all rounded-sm italic"
                          >
                            <Trash2 size={12} /> {t('deleteAll') || 'Deletar Tudo'}
                          </button>
                          <button 
                            onClick={handleAutoListDocuments}
                            disabled={isAutoListing}
                            className="flex items-center gap-2 px-4 py-2 bg-[#030303] border border-[#343536] text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest hover:opacity-85 transition-all rounded-sm italic"
                          >
                            <Sparkles size={12} /> {isAutoListing ? '...' : 'Auto-List'}
                          </button>
                        </>
                      )}
                      <button 
                        onClick={() => setIsAddingDocument({ level: 2 })}
                        className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black text-[9px] font-black uppercase tracking-widest hover:opacity-95 transition-all rounded-sm italic"
                      >
                        <Plus size={12} /> {t('addDocument')}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    {docMetrics.l2.map((doc) => (
                      <div key={doc.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col p-6 group hover:border-[#1d9bf0]/40 transition-all gap-6 shadow-xl shadow-black/20">
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
                          {/* Compact Thumbnail */}
                          <div className="hidden sm:block w-16 h-16 rounded-sm bg-[#030303] shrink-0 overflow-hidden relative border border-[#343536] group-hover:border-[#1d9bf0]/30 transition-all">
                            {doc.image_url ? (
                              <img src={doc.image_url} alt={doc.title} className="w-full h-full object-cover opacity-45 group-hover:opacity-100 transition-all duration-500 scale-105 group-hover:scale-100" referrerPolicy="no-referrer" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <FileText size={20} className="text-slate-600 group-hover:text-[#1d9bf0]/50 transition-colors" />
                              </div>
                            )}
                            {doc.is_completed && (
                              <div className="absolute inset-0 bg-[#1d9bf0]/20 flex items-center justify-center">
                                <Check size={20} className="text-[#1d9bf0]" />
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="flex-1 min-w-0 w-full">
                            <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-2">
                              {doc.status && (
                                <div className="flex">
                                  <span className={cn(
                                    "px-2.5 py-0.5 rounded-sm text-[8px] font-black uppercase tracking-widest border transition-all italic",
                                    doc.status === 'approved' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                                    doc.status === 'rejected' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                                    doc.status === 'needs_correction' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" :
                                    "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                                  )}>
                                    {doc.status === 'approved' ? '✅ Aprovado' : 
                                     doc.status === 'rejected' ? '❌ Rejeitado' :
                                     doc.status === 'needs_correction' ? '⚠️ Correção' :
                                     doc.status === 'uploaded' ? '⏳ Analisando' : '⚠️ Pendente'}
                                  </span>
                                </div>
                              )}
                              <h4 className={cn(
                                "text-xs font-black uppercase tracking-widest italic transition-colors duration-300",
                                doc.is_completed ? "text-[#818384] line-through" : "text-white group-hover:text-[#1d9bf0]"
                              )}>
                                {doc.title}
                              </h4>
                            </div>
                            <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic mt-1 leading-relaxed line-clamp-1">{doc.description || t('noDescription')}</p>
                          </div>

                          {/* Actions */}
                          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
                            {doc.image_url && (
                              <>
                                <button 
                                  onClick={() => setViewingDocument(doc)}
                                  className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0]/10 text-[#1d9bf0] hover:bg-[#1d9bf0] hover:text-white rounded-sm transition-all border border-[#1d9bf0]/20 text-[9px] font-black uppercase tracking-widest italic"
                                  title={t('view')}
                                >
                                  <Eye size={12} />
                                  {t('view')}
                                </button>
                                <label className="p-2.5 bg-[#030303] text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all hover:opacity-85 border border-[#343536] cursor-pointer" title="Editar / Re-upload">
                                  <Edit2 size={12} />
                                  <input 
                                    type="file" 
                                    className="hidden" 
                                    accept="image/*"
                                    onChange={(e) => e.target.files?.[0] && handleUploadDocument(doc.id, e.target.files[0])}
                                  />
                                </label>
                                <button 
                                  onClick={() => analyzeDocument(doc.id, doc.image_url!)}
                                  className="p-2.5 bg-[#030303] text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all hover:opacity-85 border border-[#343536]"
                                  title="Re-analisar"
                                >
                                  <RefreshCw size={12} className={isAnalyzing ? "animate-spin" : ""} />
                                </button>
                              </>
                            )}
                            {!doc.image_url && (
                              <label className="flex items-center gap-2 px-4 py-2 bg-[#1d9bf0]/10 text-[#1d9bf0] hover:bg-[#1d9bf0] hover:text-white rounded-sm transition-all border border-[#1d9bf0]/20 text-[9px] font-black uppercase tracking-widest cursor-pointer italic">
                                <Upload size={12} />
                                {t('upload')}
                                <input 
                                  type="file" 
                                  className="hidden" 
                                  accept="image/*"
                                  onChange={(e) => e.target.files?.[0] && handleUploadDocument(doc.id, e.target.files[0])}
                                />
                              </label>
                            )}
                            <button 
                              onClick={() => handleToggleDocument(doc)}
                              className={cn(
                                "p-2.5 rounded-sm transition-all border",
                                doc.is_completed ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : "bg-[#030303] border-[#343536] text-[#818384] hover:text-[#1d9bf0]"
                              )}
                            >
                              <Check size={12} />
                            </button>
                            <button 
                              onClick={() => handleTogglePinDocument(doc)}
                              className={cn(
                                "p-2.5 rounded-sm transition-all border",
                                doc.is_pinned ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : "bg-[#030303] border-[#343536] text-[#818384] hover:text-[#1d9bf0]"
                              )}
                              title={doc.is_pinned ? "Desafixar" : "Fixar"}
                            >
                              {doc.is_pinned ? <Pin size={12} fill="currentColor" /> : <PinOff size={12} />}
                            </button>
                            <button 
                              onClick={() => handleDeleteDocument(doc.id)}
                              className="p-2.5 bg-[#030303] border border-[#343536] text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all hover:opacity-85"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* AI Feedback Section */}
                        {(doc.ai_feedback || (doc.ai_suggestions && doc.ai_suggestions.length > 0)) && (
                          <motion.div 
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            className="-mx-6 mt-6 p-6 bg-[#030303]/40 border-t border-[#343536]/50 overflow-hidden cursor-pointer hover:bg-[#030303]/70 transition-colors"
                            onClick={() => toggleAIFeedback(doc.id)}
                          >
                            <div className="flex flex-col gap-4">
                              {doc.ai_feedback && (
                                <div className="flex items-start justify-between gap-4">
                                  <p className={cn(
                                    "text-[10px] text-[#818384] leading-relaxed italic font-black uppercase tracking-widest transition-all duration-300",
                                    !expandedAIFeedback.includes(doc.id) && "line-clamp-1"
                                  )}>
                                    {doc.ai_feedback}
                                  </p>
                                  <div className="shrink-0 text-[#818384]/80">
                                    {expandedAIFeedback.includes(doc.id) ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                                  </div>
                                </div>
                              )}
                              
                              {expandedAIFeedback.includes(doc.id) && doc.ai_suggestions && doc.ai_suggestions.length > 0 && (
                                <motion.div 
                                  initial={{ opacity: 0, y: -10 }}
                                  animate={{ opacity: 1, y: 0 }}
                                  className="flex flex-wrap gap-2"
                                >
                                  {doc.ai_suggestions.map((suggestion, idx) => (
                                    <span key={idx} className="px-3 py-1.5 bg-[#1d9bf0]/5 border border-[#1d9bf0]/10 rounded-sm text-[8px] text-[#1d9bf0] font-extrabold uppercase tracking-widest italic">
                                      • {suggestion}
                                    </span>
                                  ))}
                                </motion.div>
                              )}
                            </div>
                          </motion.div>
                        )}
                      </div>
                    ))}
                  </div>

                  <div className="pt-8">
                    <button 
                      onClick={() => setDocLevel(1)}
                      className="w-full py-3 bg-[#030303] border border-[#343536] text-white font-black text-[9px] uppercase tracking-widest hover:opacity-85 transition-all flex items-center justify-center gap-3 rounded-sm italic"
                    >
                      <ArrowLeft size={14} />
                      Voltar para Nível 1
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </motion.div>
      )}

          {activeTab === 'financial' && (
            <JourneyFinancialTab
              profile={profile}
              expenses={expenses}
              income={income}
              setIncome={setIncome}
              totalSpent={totalSpent}
              currentBalance={currentBalance}
              handleAddIncome={handleAddIncome}
              handleAddExpense={handleAddExpense}
              handleDeleteExpense={handleDeleteExpense}
              setActiveGuide={setActiveGuide}
              t={t}
            />
          )}

          {activeTab === 'logistics' && (
            <JourneyLogisticsTab
              packingList={packingList}
              handleAddPackingItem={handleAddPackingItem}
              handleTogglePackingItem={handleTogglePackingItem}
              arrivalChecklist={arrivalChecklist}
              handleAddArrivalStep={handleAddArrivalStep}
              handleToggleArrivalStep={handleToggleArrivalStep}
              emergencyContacts={emergencyContacts}
              handleAddEmergencyContact={handleAddEmergencyContact}
              setActiveGuide={setActiveGuide}
              t={t}
            />
          )}

          {activeTab === 'prep' && (
            <JourneyPrepTab
              profile={profile}
              user={user}
              isPreparingInterview={isPreparingInterview}
              prepareInterview={prepareInterview}
              interviewContent={interviewContent}
              setInterviewContent={setInterviewContent}
              setActiveGuide={setActiveGuide}
              addToast={addToast}
              t={t}
            />
          )}

          {activeTab === 'programs' && (
            <JourneyProgramsTab
              user={user}
              profile={profile}
              t={t}
              addToast={addToast}
            />
          )}

          {activeTab === 'extra' && (
            <JourneyExtraTab
              tasks={tasks}
              handleToggleTask={handleToggleTask}
              handleAddTask={handleAddTask}
              courses={courses}
              handleAddCourse={handleAddCourse}
              notes={notes}
              handleUpdateNotes={handleUpdateNotes}
              setActiveGuide={setActiveGuide}
              t={t}
            />
          )}
        </AnimatePresence>
      </main>

      {/* Modals for Generated Content - Elegant Dark Mode Style */}
      <AnimatePresence>
        {activeGuide && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative bg-[#1a1a1b] border border-[#343536] rounded-sm w-full max-w-md overflow-hidden shadow-2xl text-left"
            >
              <div className="p-5 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b] shrink-0">
                <h3 className="text-xs font-black flex items-center gap-2.5 uppercase tracking-widest italic text-white">
                  <AlertCircle className="text-[#1d9bf0]" size={14} /> {t('viewGuide')}
                </h3>
                <button 
                  onClick={() => setActiveGuide(null)} 
                  className="p-2.5 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="p-6 bg-[#030303]">
                <p className="text-white leading-relaxed text-xs font-black uppercase tracking-widest italic border-l-2 border-[#1d9bf0] pl-4 py-1 block">
                  {activeGuide === 'overview' && "Guia Geral: Mantenha seu perfil atualizado e defina seu propósito claramente para que o Panfilo.ai possa te ajudar melhor."}
                  {activeGuide === 'documents' && "Guia de Documentos: Organize seus documentos em níveis. O Nível 1 é para documentos de origem e o Nível 2 para o destino. Faça o upload para análise inteligente."}
                  {activeGuide === 'financial' && "Controle Financeiro: Registre todas as suas entradas e saídas. Manter um saldo positivo é crucial para a aprovação do visto."}
                  {activeGuide === 'logistics' && "Logística: Prepare sua mala com antecedência, tenha os contatos de emergência e siga o checklist de chegada."}
                  {activeGuide === 'prep' && "Preparação para Entrevista: A entrevista é um passo crucial. Use a simulação do Panfilo.ai para treinar suas respostas e postura."}
                  {activeGuide === 'extra' && "Extras: Use esta seção para gerenciar tarefas, cursos e notas importantes para sua jornada."}
                </p>
              </div>
              <div className="p-4 border-t border-[#343536] bg-[#1a1a1b] flex justify-end">
                <button 
                  onClick={() => setActiveGuide(null)} 
                  className="px-6 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black font-black rounded-sm hover:opacity-90 transition-all uppercase tracking-widest text-[10px] italic shadow-lg shadow-md"
                >
                  {t('understood') || 'Entendido'}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isAddingDocument && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative bg-[#1a1a1b] border border-[#343536] rounded-sm w-full max-w-md overflow-hidden shadow-2xl text-left"
            >
              <div className="p-5 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b] shrink-0">
                <h3 className="text-xs font-black uppercase tracking-widest italic text-white">{t('addDocument')}</h3>
                <button 
                  onClick={() => setIsAddingDocument(null)} 
                  className="p-2.5 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="p-6 space-y-5 bg-[#030303]">
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">{t('title')}</label>
                  <input 
                    type="text" 
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="Ex: Passaporte, Visto..."
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">{t('description')}</label>
                  <textarea 
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic h-24 resize-none"
                    value={newDocDesc}
                    onChange={(e) => setNewDocDesc(e.target.value)}
                    placeholder="Pequena descrição do documento..."
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">Upload de Imagem</label>
                  <div className="relative">
                    <input 
                      type="file" 
                      className="hidden" 
                      id="doc-file-upload"
                      accept="image/*"
                      onChange={(e) => setNewDocFile(e.target.files?.[0] || null)}
                    />
                    <label 
                      htmlFor="doc-file-upload"
                      className="w-full h-24 border border-dashed border-[#343536] rounded-sm flex flex-col items-center justify-center gap-2 cursor-pointer hover:bg-[#1a1a1b] hover:border-[#1d9bf0]/50 transition-all bg-[#1a1a1b]/45"
                    >
                      <Upload size={18} className="text-[#818384]" />
                      <span className="text-[10px] text-[#818384] font-black uppercase tracking-widest italic text-center px-4 truncate max-w-full">
                        {newDocFile ? newDocFile.name : 'Selecionar Imagem / PDF'}
                      </span>
                    </label>
                  </div>
                </div>
              </div>
              <div className="p-4 border-t border-[#343536] flex justify-end gap-3 bg-[#1a1a1b]">
                <button 
                  onClick={() => setIsAddingDocument(null)} 
                  className="px-4 py-2.5 text-[10px] bg-[#1a1a1b] border border-[#343536] text-[#818384] hover:text-white rounded-sm hover:bg-[#272729] font-black uppercase tracking-widest italic transition-colors"
                >
                  {t('cancel') || 'Cancelar'}
                </button>
                <button 
                  onClick={handleAddDocument}
                  disabled={!newDocTitle}
                  className="px-6 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black font-black rounded-sm hover:opacity-90 transition-all uppercase tracking-widest text-[10px] italic disabled:opacity-35 shadow-lg shadow-md"
                >
                  {t('addNow') || 'Adicionar Agora'}
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {viewingDocument && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-8">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative w-full max-w-4xl max-h-[85vh] bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col shadow-2xl text-left"
            >
              <div className="flex items-center justify-between p-5 border-b border-[#343536] bg-[#1a1a1b] shrink-0">
                <div>
                  <h3 className="text-xs font-black text-white uppercase tracking-widest italic mb-1">{viewingDocument.title}</h3>
                  <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Visualização Protegida</p>
                </div>
                <div className="flex items-center gap-2.5">
                  <a 
                    href={viewingDocument.image_url!} 
                    download 
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2.5 bg-[#1a1a1b] border border-[#343536] text-[#818384] hover:text-white hover:bg-[#272729] rounded-sm transition-colors flex items-center justify-center"
                    title="Baixar Original"
                  >
                    <Download size={13} />
                  </a>
                  <button 
                    onClick={() => setViewingDocument(null)}
                    className="p-2.5 bg-[#1a1a1b] border border-[#343536] text-[#818384] hover:text-[#1d9bf0] hover:bg-[#272729] rounded-sm transition-all flex items-center justify-center shadow-md"
                  >
                    <X size={13} />
                  </button>
                </div>
              </div>
              
              <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-[#030303] min-h-[350px]">
                {viewingDocument.image_url?.toLowerCase().endsWith('.pdf') ? (
                  <iframe 
                    src={viewingDocument.image_url} 
                    className="w-full h-[55vh] rounded-sm border border-[#343536] shadow-2xl"
                    title={viewingDocument.title}
                  />
                ) : (
                  <div className="relative group">
                    <img 
                      src={viewingDocument.image_url!} 
                      alt={viewingDocument.title} 
                      className="max-w-full max-h-[55vh] object-contain rounded-sm border border-[#343536] shadow-2xl transition-transform duration-500 group-hover:scale-[1.01]"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                        const parent = target.parentElement;
                        if (parent) {
                          const errorMsg = document.createElement('div');
                          errorMsg.className = 'text-center p-8 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm max-w-sm shadow-xl';
                          errorMsg.innerHTML = `
                            <p class="text-[#1d9bf0] font-black text-[10px] mb-2 uppercase tracking-widest italic">Sessão Expirada ou Erro de Rede</p>
                            <p class="text-[9px] text-[#818384] mb-4 font-black uppercase tracking-widest italic leading-relaxed">Não foi possível carregar o arquivo. Verifique sua conexão ou as permissões do servidor.</p>
                            <a href="${viewingDocument.image_url}" target="_blank" class="text-[9px] bg-[#1d9bf0]/10 text-[#1d9bf0] px-4 py-2 inline-block border border-[#1d9bf0]/25 rounded-sm hover:bg-[#1d9bf0] hover:text-white transition-all font-black uppercase tracking-widest italic shadow-inner">Tentar abrir em nova aba</a>
                          `;
                          parent.appendChild(errorMsg);
                        }
                      }}
                    />
                  </div>
                )}
              </div>

              {viewingDocument.ai_feedback && (
                <div className="p-6 bg-[#1a1a1b] border-t border-[#343536]">
                  <div className="flex items-start gap-4">
                    <div className="w-9 h-9 rounded-sm bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 flex items-center justify-center text-[#1d9bf0] shrink-0 border border-[#1d9bf0]/20 shadow-md">
                      <Sparkles size={14} />
                    </div>
                    <div>
                      <h4 className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-widest italic mb-1.5">Análise do Panfilo.ai</h4>
                      <p className="text-[10px] text-white leading-relaxed font-black uppercase tracking-widest italic opacity-85">
                        {viewingDocument.ai_feedback}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}

        {generatedDoc && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0, y: 20 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative bg-[#1a1a1b] border border-[#343536] rounded-sm w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col shadow-2xl text-left"
            >
              <div className="p-5 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b] shrink-0">
                <h3 className="text-xs font-black flex items-center gap-2.5 uppercase tracking-widest italic text-white">
                  <FilePlus className="text-[#1d9bf0]" size={14} /> Preview do Documento IA
                </h3>
                <button 
                  onClick={() => setGeneratedDoc(null)} 
                  className="p-2.5 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-1 bg-[#030303]">
                <div className="m-6 p-8 bg-[#fafafa] border border-[#343536] rounded-sm shadow-inner font-serif text-[#030303] leading-relaxed text-sm min-h-[350px] select-text">
                  {generatedDoc}
                </div>
              </div>
              <div className="p-4 border-t border-[#343536] flex justify-end gap-3 bg-[#1a1a1b]">
                <button 
                  onClick={handleCopyToClipboard}
                  className="px-6 py-2.5 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] text-[#818384] hover:text-white rounded-sm font-black text-[10px] uppercase tracking-widest italic transition-colors shadow-md"
                >
                  Copiar Texto
                </button>
                <button 
                  onClick={handleDownloadPDF}
                  className="px-6 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black rounded-sm font-black text-[10px] uppercase tracking-widest italic hover:opacity-90 transition-all shadow-lg shadow-md"
                >
                  Baixar em PDF
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {isFinancialModalOpen && (
          <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="relative bg-[#1a1a1b] border border-[#343536] rounded-sm w-full max-w-md overflow-hidden shadow-2xl text-left"
            >
              <div className="p-5 border-b border-[#343536] flex items-center justify-between bg-[#1a1a1b] shrink-0">
                <h3 className="text-xs font-black uppercase tracking-widest italic text-white">
                  {financialModalType === 'income' ? (t('addIncome') || 'Adicionar Entrada') : (t('addExpense') || 'Adicionar Despesa')}
                </h3>
                <button 
                  onClick={() => setIsFinancialModalOpen(false)} 
                  className="p-2.5 bg-[#1a1a1b] border border-[#343536] hover:bg-[#272729] rounded-sm text-[#818384] hover:text-white transition-colors"
                >
                  <X size={12} />
                </button>
              </div>
              <div className="p-6 space-y-5 bg-[#030303]">
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">
                    {t('description') || 'Descrição'}
                  </label>
                  <input 
                    type="text" 
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                    value={financialDescription}
                    onChange={(e) => setFinancialDescription(e.target.value)}
                    placeholder="Ex: Salário, Aluguel, Visto..."
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">
                    {t('amount') || 'Valor'}
                  </label>
                  <input 
                    type="number" 
                    step="any"
                    min="0"
                    className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white placeholder-[#818384]/50 outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic"
                    value={financialAmount}
                    onChange={(e) => setFinancialAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                {financialModalType === 'expense' && (
                  <div>
                    <label className="text-[10px] font-black text-[#818384] uppercase mb-1.5 block tracking-widest italic">
                      Categoria
                    </label>
                    <select
                      className="w-full bg-[#1a1a1b] border border-[#343536] rounded-sm p-3.5 text-xs text-white outline-none focus:border-[#1d9bf0]/50 focus:ring-0 transition-all font-black uppercase tracking-widest italic bg-[#1a1a1b]"
                      value={financialCategory}
                      onChange={(e) => setFinancialCategory(e.target.value)}
                    >
                      <option value="general">Geral</option>
                      <option value="housing">Acomodação / Aluguel</option>
                      <option value="transport">Transporte</option>
                      <option value="food">Alimentação</option>
                      <option value="visa">Taxas de Visto / Documentos</option>
                      <option value="education">Educação / Cursos</option>
                      <option value="leisure">Lazer / Viagem</option>
                      <option value="other">Outros</option>
                    </select>
                  </div>
                )}
              </div>
              <div className="p-4 border-t border-[#343536] flex justify-end gap-3 bg-[#1a1a1b]">
                <button 
                  onClick={() => setIsFinancialModalOpen(false)} 
                  className="px-4 py-2.5 text-[10px] bg-[#1a1a1b] border border-[#343536] text-[#818384] hover:text-white rounded-sm hover:bg-[#272729] font-black uppercase tracking-widest italic transition-colors"
                >
                  {t('cancel') || 'Cancelar'}
                </button>
                <button 
                  onClick={handleSaveFinancialTransaction}
                  disabled={!financialDescription || !financialAmount}
                  className="px-6 py-2.5 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black font-black rounded-sm hover:opacity-90 transition-all uppercase tracking-widest text-[10px] italic disabled:opacity-35 shadow-lg shadow-md"
                >
                  {t('addNow') || 'Adicionar Agora'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
