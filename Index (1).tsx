import { useState, useCallback, useEffect, useRef, Component } from "react";
import { Link } from "react-router-dom";
import { Building2, ShieldCheck, LogOut, Heart, UserPlus } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/matme/Header";
import { EnergyStatus } from "@/components/matme/EnergyStatus";
import { MatVisualizer } from "@/components/matme/MatVisualizer";
import { ModeControls } from "@/components/matme/ModeControls";
import { NinaAssistant } from "@/components/matme/NinaAssistant";
import { HospitalityMode } from "@/components/matme/HospitalityMode";
import { SeniorBalanceMode, RehabGentleMode, MindfulWorkplaceMode, TherapeuticMode } from "@/components/matme/submodes";
import { SeniorCheckinModal } from "@/components/senior/SeniorCheckinModal";
import { SeniorProfileSetup } from "@/components/senior/SeniorProfileSetup";
import { ProjectorProvider, SceneSelector, useProjector } from "@/components/projector";
import { ProjectorOverlay } from "@/components/projector/ProjectorOverlay";
import { useAudioEngine } from "@/hooks/useAudioEngine";
import { useSensorSimulation } from "@/hooks/useSensorSimulation";
import { useNinaTTS } from "@/hooks/useNinaTTS";
import { useNinaAI } from "@/hooks/useNinaAI";
import { useLanguage } from "@/hooks/useLanguage";
import { useCustomGreeting } from "@/hooks/useCustomGreeting";
import { useSeniorProfile } from "@/hooks/useSeniorProfile";
import { useDailyCheckin } from "@/hooks/useDailyCheckin";
import { 
  getActiveMode, 
  mapHospitalitySessionToMode,
  type AppContext, 
  type PersonalMode, 
  type HospitalitySession, 
  type NinaMessage 
} from "@/types/matme";

// Error Boundary para capturar crashes de WebGL/Three.js no ProjectorOverlay
interface ErrorBoundaryProps {
  children: React.ReactNode;
  onClose: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message?: string;
}

class ProjectorOverlayErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message ?? "Erro desconhecido" };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("ProjectorOverlay crashed:", error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: undefined });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-5 shadow-lg">
            <p className="text-sm font-semibold text-foreground">Não foi possível abrir o projetor</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {this.state.message ?? "Ocorreu um erro ao carregar o módulo 3D."}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={this.handleRetry}>Tentar novamente</Button>
              <Button variant="outline" onClick={this.props.onClose}>
                Fechar
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

// Inner component that uses projector context
function IndexContent() {
  const { setSensorData, setMode, isActive: isProjectorActive, closeProjector, currentScene, setScene, openProjector } = useProjector();
  const [showSceneSelector, setShowSceneSelector] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  
  // New unified context state
  const [appContext, setAppContext] = useState<AppContext>({ 
    type: 'personal', 
    mode: 'idle' 
  });
  
  // Derive active mode from context
  const activeMode: PersonalMode = appContext.type === 'personal' 
    ? appContext.mode 
    : appContext.activeMode;
  
  // Derive hospitality state from context
  const isHospitalityMode = appContext.type === 'hospitality';
  const hospitalitySession = appContext.type === 'hospitality' ? appContext.context.session : null;
  
  // Exit confirmation dialog state
  const [showExitConfirmation, setShowExitConfirmation] = useState(false);
  
  // Establishment name with localStorage persistence
  const [establishmentName, setEstablishmentName] = useState<string>(() => {
    return localStorage.getItem('matme_establishment_name') || "";
  });

  // Persist establishment name to localStorage
  useEffect(() => {
    localStorage.setItem('matme_establishment_name', establishmentName);
  }, [establishmentName]);
  
  // Language hook
  const { language, setLanguage, messages, availableLanguages } = useLanguage();
  
  // Custom greeting hook
  const { customGreeting, setCustomGreeting, userName, setUserName, resetGreeting, getEffectiveGreeting, defaultGreeting } = useCustomGreeting(language);
  
  const initialMessage: NinaMessage = {
    id: "1",
    text: getEffectiveGreeting(),
    timestamp: new Date(),
    isNina: true,
  };
  
  const [ninaMessages, setNinaMessages] = useState<NinaMessage[]>([initialMessage]);

  const { isAudioEnabled, enableAudio, playAmbient, stopAmbient, playNotification } = useAudioEngine();
  const sensors = useSensorSimulation(activeMode);

  // Sync sensors and mode with projector context
  useEffect(() => {
    setSensorData(sensors);
  }, [sensors, setSensorData]);

  useEffect(() => {
    setMode(activeMode);
  }, [activeMode, setMode]);
  const { speak, isSpeaking, apiKey, setApiKey, unlockAudio, portugueseVoices, voicesByLanguage, selectedVoiceURI, selectVoice, speechRate, setSpeechRate, speechPitch, setSpeechPitch } = useNinaTTS();
  const { sendMessage: sendAIMessage, isLoading: isAILoading, resetConversation } = useNinaAI();

  // Senior profile and check-in hooks
  const { profile: seniorProfile, profileId: seniorProfileId, createProfile, clearProfile } = useSeniorProfile();
  const { todayCheckin, checkTodayStatus } = useDailyCheckin(seniorProfileId);
  
  // Senior modals state
  const [showCheckinModal, setShowCheckinModal] = useState(false);
  const [showProfileSetup, setShowProfileSetup] = useState(false);
  const lastModeRef = useRef<PersonalMode | null>(null);

  // Auto-unlock audio on first user interaction and speak greeting
  useEffect(() => {
    let hasTriggered = false;
    
    const handleFirstInteraction = async () => {
      if (hasTriggered) return;
      hasTriggered = true;
      
      unlockAudio();
      if (!isAudioEnabled) {
        await enableAudio();
      }
      
      // Speak initial greeting after audio is enabled
      setTimeout(() => {
        speak(getEffectiveGreeting(), language);
      }, 700);
      
      // Remove listeners after first interaction
      document.removeEventListener('click', handleFirstInteraction);
      document.removeEventListener('touchstart', handleFirstInteraction);
      document.removeEventListener('keydown', handleFirstInteraction);
    };

    document.addEventListener('click', handleFirstInteraction, { once: true });
    document.addEventListener('touchstart', handleFirstInteraction, { once: true });
    document.addEventListener('keydown', handleFirstInteraction, { once: true });

    return () => {
      document.removeEventListener('click', handleFirstInteraction);
      document.removeEventListener('touchstart', handleFirstInteraction);
      document.removeEventListener('keydown', handleFirstInteraction);
    };
  }, [unlockAudio, enableAudio, isAudioEnabled, speak, getEffectiveGreeting, language]);

  // Update initial message when language or custom greeting changes
  useEffect(() => {
    const effectiveGreeting = getEffectiveGreeting();
    setNinaMessages(prev => {
      if (prev.length === 1 && prev[0].id === "1") {
        return [{
          ...prev[0],
          text: effectiveGreeting,
        }];
      }
      return prev;
    });
  }, [getEffectiveGreeting, language, customGreeting]);

  // Stop speaking
  const handleStopSpeaking = useCallback(() => {
    if ('speechSynthesis' in window) {
      speechSynthesis.cancel();
    }
  }, []);

  const addNinaMessage = useCallback((text: string) => {
    const newMessage: NinaMessage = {
      id: Date.now().toString(),
      text,
      timestamp: new Date(),
      isNina: true,
    };
    setNinaMessages((prev) => [...prev, newMessage]);
  }, []);

  const handleClearConversation = useCallback(() => {
    setNinaMessages([{
      id: "1",
      text: getEffectiveGreeting(),
      timestamp: new Date(),
      isNina: true,
    }]);
    resetConversation();
  }, [resetConversation, getEffectiveGreeting]);

  // Senior mode check-in trigger
  useEffect(() => {
    const isSeniorMode = activeMode === 'senior' || activeMode === 'senior_balance';
    const wasNotSeniorMode = lastModeRef.current !== 'senior' && lastModeRef.current !== 'senior_balance';
    
    // Entering senior mode
    if (isSeniorMode && wasNotSeniorMode && lastModeRef.current !== null) {
      // Check today's check-in status
      checkTodayStatus().then((checkin) => {
        if (!checkin) {
          // No check-in today - ask how they're doing
          const checkinPrompts: Record<string, string> = {
            pt: 'Olá! Como está hoje? Gostaria de fazer o seu check-in diário de bem-estar?',
            en: 'Hello! How are you today? Would you like to do your daily wellness check-in?',
            es: '¡Hola! ¿Cómo está hoy? ¿Le gustaría hacer su check-in diario de bienestar?',
            fr: 'Bonjour ! Comment allez-vous aujourd\'hui ? Voulez-vous faire votre check-in bien-être quotidien ?',
            de: 'Hallo! Wie geht es Ihnen heute? Möchten Sie Ihren täglichen Wellness-Check-in machen?',
            zh: '您好！今天感觉如何？想做每日健康签到吗？',
          };
          
          const prompt = checkinPrompts[language] || checkinPrompts.pt;
          
          setTimeout(() => {
            addNinaMessage(prompt);
            if (isAudioEnabled) {
              speak(prompt, language);
            }
            
            // Show check-in modal after speaking
            setTimeout(() => {
              if (seniorProfileId) {
                setShowCheckinModal(true);
              } else {
                setShowProfileSetup(true);
              }
            }, 2000);
          }, 1500);
        }
      });
    }
    
    lastModeRef.current = activeMode;
  }, [activeMode, checkTodayStatus, seniorProfileId, addNinaMessage, isAudioEnabled, speak, language]);

  // Handle mode change - works in both personal and hospitality contexts
  const handleModeChange = useCallback(
    (mode: PersonalMode) => {
      // Reset AI conversation when changing modes
      if (mode !== activeMode) {
        resetConversation();
      }
      
      // Update context based on current type
      if (appContext.type === 'hospitality') {
        setAppContext({
          ...appContext,
          activeMode: mode
        });
      } else {
        setAppContext({ type: 'personal', mode });
      }

      if (mode === "idle") {
        stopAmbient();
      } else {
        playAmbient(mode);
      }

      const response = messages.modeResponses[mode];
      addNinaMessage(response);

      if (isAudioEnabled) {
        playNotification();
        setTimeout(() => speak(response, language), 300);
      }
    },
    [activeMode, appContext, resetConversation, playAmbient, stopAmbient, addNinaMessage, isAudioEnabled, playNotification, speak, messages.modeResponses, language],
  );

  const handleUserMessage = useCallback(
    async (text: string) => {
      const userMessage: NinaMessage = {
        id: Date.now().toString(),
        text,
        timestamp: new Date(),
        isNina: false,
      };
      setNinaMessages((prev) => [...prev, userMessage]);

      // Use AI for all active modes
      if (activeMode !== 'idle') {
        try {
          // Pass currentScene when projector is active
          const aiResponse = await sendAIMessage(
            text, 
            activeMode, 
            undefined, 
            language,
            isProjectorActive ? currentScene : undefined
          );
          addNinaMessage(aiResponse);
          if (isAudioEnabled) {
            speak(aiResponse, language);
          }
        } catch (error) {
          console.error('AI error:', error);
          const fallbackResponse = messages.errors.aiError;
          addNinaMessage(fallbackResponse);
          if (isAudioEnabled) {
            speak(fallbackResponse, language);
          }
        }
        return;
      }

      // Idle mode - simple response
      const response = messages.errors.idleMode;
      addNinaMessage(response);
      if (isAudioEnabled) {
        speak(response, language);
      }
    },
    [activeMode, sendAIMessage, addNinaMessage, isAudioEnabled, speak, language, messages.errors, isProjectorActive, currentScene],
  );

  const handleToggleConnection = useCallback(() => {
    const newState = !isConnected;
    setIsConnected(newState);

    const message = newState ? messages.connection.connected : messages.connection.disconnected;

    addNinaMessage(message);

    if (isAudioEnabled) {
      playNotification();
      speak(message, language);
    }
  }, [isConnected, addNinaMessage, isAudioEnabled, playNotification, speak, messages.connection, language]);

  const handleEnableAudio = useCallback(async () => {
    // First unlock audio for TTS (important for Android)
    unlockAudio();

    await enableAudio();
    const message = messages.audio.enabled;
    addNinaMessage(message);

    // Longer delay for Android to ensure audio is fully unlocked
    setTimeout(() => speak(message, language), 500);
  }, [enableAudio, addNinaMessage, speak, unlockAudio, messages.audio, language]);

  const handleTestVoice = useCallback(() => {
    unlockAudio();
    speak(messages.audio.testVoice, language);
  }, [speak, unlockAudio, messages.audio, language]);

  const handleLanguageChange = useCallback((lang: string) => {
    setLanguage(lang as any);
  }, [setLanguage]);

  // Hospitality Mode Handlers
  const handleHospitalitySessionSelect = useCallback((sessionType: HospitalitySession) => {
    // Map hospitality session to appropriate mode
    const modeMap: Record<HospitalitySession, PersonalMode> = {
      'quick_stretch': 'zen',
      'deep_breath': 'massage',
      'full_relax': 'senior_balance',
    };
    
    const mode = modeMap[sessionType];
    
    // Update context with session and active mode
    setAppContext({
      type: 'hospitality',
      context: { 
        establishment: establishmentName, 
        session: sessionType 
      },
      activeMode: mode
    });
    
    if (mode !== "idle") {
      playAmbient(mode);
    }
    
    const sessionMessages: Record<string, Record<string, string>> = {
      quick_stretch: {
        pt: 'Vamos começar o alongamento rápido! Siga as instruções na tela.',
        en: 'Let\'s start the quick stretch! Follow the instructions on screen.',
        fr: 'Commençons l\'étirement rapide ! Suivez les instructions à l\'écran.',
        es: '¡Comencemos el estiramiento rápido! Siga las instrucciones en pantalla.',
        zh: '让我们开始快速拉伸！请按屏幕指示操作。',
        de: 'Lass uns mit dem schnellen Dehnen beginnen! Folge den Anweisungen auf dem Bildschirm.',
      },
      deep_breath: {
        pt: 'Sessão de respiração profunda iniciada. Relaxe e inspire.',
        en: 'Deep breathing session started. Relax and breathe in.',
        fr: 'Session de respiration profonde commencée. Détendez-vous et inspirez.',
        es: 'Sesión de respiración profunda iniciada. Relájese e inhale.',
        zh: '深呼吸课程开始。放松并吸气。',
        de: 'Tiefe Atemsitzung gestartet. Entspanne dich und atme ein.',
      },
      full_relax: {
        pt: 'Relaxamento completo ativado. Aproveite esta experiência de bem-estar.',
        en: 'Full relaxation activated. Enjoy this wellness experience.',
        fr: 'Relaxation complète activée. Profitez de cette expérience de bien-être.',
        es: 'Relajación completa activada. Disfrute de esta experiencia de bienestar.',
        zh: '完全放松模式已激活。享受这次健康体验。',
        de: 'Vollständige Entspannung aktiviert. Genieße dieses Wellness-Erlebnis.',
      },
    };
    
    const message = sessionMessages[sessionType][language] || sessionMessages[sessionType].en;
    addNinaMessage(message);
    
    if (isAudioEnabled) {
      playNotification();
      setTimeout(() => speak(message, language), 300);
    }
  }, [establishmentName, playAmbient, addNinaMessage, isAudioEnabled, playNotification, speak, language]);

  const handleExitHospitalityMode = useCallback(() => {
    setAppContext({ type: 'personal', mode: 'idle' });
    stopAmbient();
    
    const exitMessages: Record<string, string> = {
      pt: 'Obrigado pela sua visita! Esperamos vê-lo novamente.',
      en: 'Thank you for your visit! We hope to see you again.',
      fr: 'Merci pour votre visite ! Nous espérons vous revoir.',
      es: '¡Gracias por su visita! Esperamos verle de nuevo.',
      zh: '感谢您的光临！期待再次见到您。',
      de: 'Vielen Dank für Ihren Besuch! Wir hoffen, Sie bald wiederzusehen.',
    };
    
    const message = exitMessages[language] || exitMessages.en;
    addNinaMessage(message);
    
    if (isAudioEnabled) {
      speak(message, language);
    }
  }, [stopAmbient, addNinaMessage, isAudioEnabled, speak, language]);

  const handleToggleHospitalityMode = useCallback(() => {
    if (isHospitalityMode) {
      handleExitHospitalityMode();
    } else {
      setAppContext({
        type: 'hospitality',
        context: { establishment: establishmentName, session: null },
        activeMode: 'idle'
      });
      
      const welcomeMessages: Record<string, string> = {
        pt: 'Modo Hospitalidade ativado! Bem-vindo ao nosso espaço de bem-estar.',
        en: 'Hospitality Mode activated! Welcome to our wellness space.',
        fr: 'Mode Hospitalité activé ! Bienvenue dans notre espace bien-être.',
        es: '¡Modo Hospitalidad activado! Bienvenido a nuestro espacio de bienestar.',
        zh: '酒店模式已激活！欢迎来到我们的健康空间。',
        de: 'Gastfreundschaftsmodus aktiviert! Willkommen in unserem Wellnessbereich.',
      };
      
      const message = welcomeMessages[language] || welcomeMessages.en;
      addNinaMessage(message);
      
      if (isAudioEnabled) {
        speak(message, language);
      }
    }
  }, [isHospitalityMode, handleExitHospitalityMode, establishmentName, addNinaMessage, isAudioEnabled, speak, language]);

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header
        isConnected={isConnected}
        isAudioEnabled={isAudioEnabled}
        onToggleConnection={handleToggleConnection}
        onEnableAudio={handleEnableAudio}
      />

      {/* Hospitality Banner */}
      {appContext.type === "hospitality" && (
        <div className="relative w-full bg-gradient-to-r from-amber-50/10 to-amber-100/5 dark:from-amber-500/15 dark:to-amber-400/10 border-b border-amber-200/50 dark:border-amber-500/30 py-2.5 px-4 backdrop-blur-sm animate-fade-in [animation-duration:400ms]">
          <div className="flex items-center justify-between max-w-7xl mx-auto">
            <div className="flex items-center gap-3">
              <div className="flex-shrink-0 w-8 h-8 rounded-full bg-amber-500/10 dark:bg-amber-500/20 flex items-center justify-center">
                <Building2 className="h-4 w-4 text-amber-700 dark:text-amber-400" />
              </div>
              <div>
                <p className="text-xs font-medium text-amber-800/80 dark:text-amber-300/90 uppercase tracking-wide">
                  {language === 'pt' ? 'Modo Convidado' :
                   language === 'es' ? 'Modo Invitado' :
                   language === 'fr' ? 'Mode Invité' :
                   language === 'de' ? 'Gastmodus' :
                   language === 'zh' ? '访客模式' : 'Guest Mode'}
                </p>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-200 truncate max-w-xs">
                  {appContext.context.establishment || "Wellness Space"}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="flex items-center gap-1.5 text-amber-800/70 dark:text-amber-300/80 text-xs cursor-help">
                      <ShieldCheck className="h-3.5 w-3.5 animate-pulse-slow" />
                      <span>
                        {language === 'pt' ? 'Dados não guardados' :
                         language === 'es' ? 'Datos no guardados' :
                         language === 'fr' ? 'Données non enregistrées' :
                         language === 'de' ? 'Keine Daten gespeichert' :
                         language === 'zh' ? '数据未保存' : 'No data saved'}
                      </span>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="max-w-xs">
                    <p className="text-xs">
                      {language === 'pt' ? 'Os seus dados não são guardados. Sessão 100% privada.' :
                       language === 'es' ? 'Sus datos no se guardan. Sesión 100% privada.' :
                       language === 'fr' ? 'Vos données ne sont pas enregistrées. Session 100% privée.' :
                       language === 'de' ? 'Ihre Daten werden nicht gespeichert. 100% private Sitzung.' :
                       language === 'zh' ? '您的数据不会被保存。100%私密会话。' :
                       'Your data is not saved. 100% private session.'}
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <button
                onClick={() => setShowExitConfirmation(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-600/10 hover:bg-amber-600/20 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 text-xs font-medium transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>
                  {language === 'pt' ? 'Sair' :
                   language === 'es' ? 'Salir' :
                   language === 'fr' ? 'Quitter' :
                   language === 'de' ? 'Beenden' :
                   language === 'zh' ? '退出' : 'Exit'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="flex-1 container max-w-7xl mx-auto p-4 md:p-6">
        {/* Hospitality Mode - Full Width when active */}
        {isHospitalityMode && !hospitalitySession && (
          <div className="mb-6">
            <HospitalityMode
              locationName={establishmentName || undefined}
              language={language}
              onSelectSession={handleHospitalitySessionSelect}
              onExit={handleExitHospitalityMode}
            />
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Status & Controls */}
          <div className="space-y-6">
            <EnergyStatus language={language} />
            
            <ModeControls currentMode={activeMode} onModeChange={handleModeChange} />
            
            {/* Hospitality Mode Toggle & Config */}
            <div className="p-4 rounded-xl border border-border/50 bg-card/50 backdrop-blur-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-foreground">
                  {language === 'pt' ? 'Modo Hospitalidade' :
                   language === 'es' ? 'Modo Hospitalidad' :
                   language === 'fr' ? 'Mode Hospitalité' :
                   language === 'de' ? 'Gastfreundschaftsmodus' :
                   language === 'zh' ? '酒店模式' :
                   'Hospitality Mode'}
                </span>
                <button
                  onClick={handleToggleHospitalityMode}
                  className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                    isHospitalityMode ? 'bg-primary' : 'bg-muted'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-background transition-transform ${
                      isHospitalityMode ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
              
              {isHospitalityMode && (
                <>
                  <input
                    type="text"
                    value={establishmentName}
                    onChange={(e) => setEstablishmentName(e.target.value)}
                    placeholder={
                      language === 'pt' ? 'Nome do hotel/spa...' :
                      language === 'es' ? 'Nombre del hotel/spa...' :
                      language === 'fr' ? 'Nom de l\'hôtel/spa...' :
                      language === 'de' ? 'Hotel-/Spa-Name...' :
                      language === 'zh' ? '酒店/水疗中心名称...' :
                      'Hotel/Spa name...'
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-border/50 bg-background/50 focus:outline-none focus:ring-2 focus:ring-primary/50"
                  />
                  <Link 
                    to="/admin" 
                    className="flex items-center justify-center gap-2 w-full px-3 py-2 text-sm rounded-lg border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>
                      <circle cx="12" cy="12" r="3"/>
                    </svg>
                    {language === 'pt' ? 'Configurações Admin' :
                     language === 'es' ? 'Configuración Admin' :
                     language === 'fr' ? 'Paramètres Admin' :
                     language === 'de' ? 'Admin-Einstellungen' :
                     language === 'zh' ? '管理员设置' :
                     'Admin Settings'}
                  </Link>
                </>
              )}
            </div>
          </div>

          {/* Center Column - Mat Visualizer & Submodes */}
          <div className="lg:col-span-1 space-y-4">
            <MatVisualizer sensors={sensors} mode={activeMode} language={language} onOpenProjector={() => setShowSceneSelector(true)} />
            
            {/* Specialized Submodes */}
            {activeMode === 'senior_balance' && (
              <SeniorBalanceMode 
                language={language} 
                onComplete={() => addNinaMessage(messages.modeResponses.senior_balance)}
              />
            )}
            {activeMode === 'rehab_gentle' && (
              <RehabGentleMode 
                language={language}
                onComplete={() => addNinaMessage(messages.modeResponses.rehab_gentle)}
              />
            )}
            {activeMode === 'mindful_workplace' && (
              <MindfulWorkplaceMode 
                language={language}
                onComplete={() => addNinaMessage(messages.modeResponses.mindful_workplace)}
              />
            )}
            {activeMode === 'therapeutic' && (
              <TherapeuticMode 
                language={language}
                sensors={sensors}
                onComplete={() => addNinaMessage(messages.modeResponses.therapeutic || 'Sessão terapêutica concluída.')}
              />
            )}

            {/* Senior+ Care Card */}
            {(activeMode === 'senior' || activeMode === 'senior_balance') && (
              <div className="p-4 rounded-xl bg-gradient-to-br from-rose-50/50 to-pink-50/50 dark:from-rose-950/30 dark:to-pink-950/30 border border-rose-200/50 dark:border-rose-800/30 space-y-3">
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                  <Heart className="h-5 w-5" />
                  <h3 className="font-semibold">
                    {language === 'pt' ? 'Sénior+' :
                     language === 'es' ? 'Senior+' :
                     language === 'fr' ? 'Senior+' :
                     language === 'de' ? 'Senior+' :
                     language === 'zh' ? '老年关怀+' : 'Senior+'}
                  </h3>
                </div>
                
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      if (seniorProfileId) {
                        setShowCheckinModal(true);
                      } else {
                        setShowProfileSetup(true);
                      }
                    }}
                    className="gap-2 bg-rose-100/50 dark:bg-rose-900/30 border-rose-300/50 dark:border-rose-700/50 hover:bg-rose-200/50 dark:hover:bg-rose-800/30"
                  >
                    <Heart className="h-4 w-4" />
                    {language === 'pt' ? 'Check-in' :
                     language === 'es' ? 'Check-in' :
                     language === 'fr' ? 'Check-in' :
                     language === 'de' ? 'Check-in' :
                     language === 'zh' ? '签到' : 'Check-in'}
                  </Button>
                  
                  {!seniorProfileId && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setShowProfileSetup(true)}
                      className="gap-2"
                    >
                      <UserPlus className="h-4 w-4" />
                      {language === 'pt' ? 'Criar Perfil' :
                       language === 'es' ? 'Crear Perfil' :
                       language === 'fr' ? 'Créer Profil' :
                       language === 'de' ? 'Profil erstellen' :
                       language === 'zh' ? '创建资料' : 'Create Profile'}
                    </Button>
                  )}
                  
                  <Link to="/caregiver">
                    <Button variant="ghost" size="sm" className="gap-2 text-muted-foreground">
                      {language === 'pt' ? 'Portal Cuidador' :
                       language === 'es' ? 'Portal Cuidador' :
                       language === 'fr' ? 'Portail Aidant' :
                       language === 'de' ? 'Betreuerportal' :
                       language === 'zh' ? '护理门户' : 'Caregiver Portal'}
                    </Button>
                  </Link>
                </div>
                
                {seniorProfile && (
                  <p className="text-xs text-muted-foreground">
                    {language === 'pt' ? `Perfil: ${seniorProfile.name}` :
                     language === 'es' ? `Perfil: ${seniorProfile.name}` :
                     language === 'fr' ? `Profil: ${seniorProfile.name}` :
                     language === 'de' ? `Profil: ${seniorProfile.name}` :
                     language === 'zh' ? `资料: ${seniorProfile.name}` :
                     `Profile: ${seniorProfile.name}`}
                  </p>
                )}
                
                {todayCheckin && (
                  <p className="text-xs text-green-600 dark:text-green-400">
                    ✓ {language === 'pt' ? 'Check-in de hoje completo' :
                       language === 'es' ? 'Check-in de hoy completo' :
                       language === 'fr' ? 'Check-in d\'aujourd\'hui terminé' :
                       language === 'de' ? 'Heutiger Check-in abgeschlossen' :
                       language === 'zh' ? '今日签到完成' : 'Today\'s check-in complete'}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Right Column - Nina Assistant */}
          <div className="lg:row-span-2 h-[400px] lg:h-auto">
            <NinaAssistant
              messages={ninaMessages}
              isSpeaking={isSpeaking}
              apiKey={apiKey}
              onSendMessage={handleUserMessage}
              onApiKeyChange={setApiKey}
              onClearConversation={handleClearConversation}
              portugueseVoices={portugueseVoices}
              voicesByLanguage={voicesByLanguage}
              selectedVoiceURI={selectedVoiceURI}
              onVoiceChange={selectVoice}
              onTestVoice={handleTestVoice}
              speechRate={speechRate}
              onRateChange={setSpeechRate}
              speechPitch={speechPitch}
              onPitchChange={setSpeechPitch}
              language={language}
              onLanguageChange={handleLanguageChange}
              availableLanguages={availableLanguages}
              uiMessages={messages.ui}
              onModeChange={handleModeChange}
              onStopSpeaking={handleStopSpeaking}
              customGreeting={customGreeting}
              onCustomGreetingChange={setCustomGreeting}
              onResetGreeting={resetGreeting}
              defaultGreeting={defaultGreeting}
              userName={userName}
              onUserNameChange={setUserName}
            />
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/50 py-4 mt-auto">
        <div className="container max-w-7xl mx-auto px-4 flex items-center justify-between text-xs text-muted-foreground">
          <span>© 2024 Matme - AI Smart Mat Controller</span>
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${isConnected ? "bg-primary" : "bg-muted-foreground"}`} />
            <span>{isConnected ? "Online" : "Offline"}</span>
          </div>
        </div>
      </footer>

      {/* Exit Confirmation Dialog */}
      <AlertDialog open={showExitConfirmation} onOpenChange={setShowExitConfirmation}>
        <AlertDialogContent className="border-border bg-card">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {language === 'pt' ? 'Sair do Modo Convidado?' :
               language === 'es' ? '¿Salir del Modo Invitado?' :
               language === 'fr' ? 'Quitter le Mode Invité ?' :
               language === 'de' ? 'Gastmodus beenden?' :
               language === 'zh' ? '退出访客模式？' : 'Exit Guest Mode?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {language === 'pt' ? 'A sua sessão será encerrada e todos os dados da sessão serão apagados.' :
               language === 'es' ? 'Su sesión se cerrará y todos los datos de la sesión se eliminarán.' :
               language === 'fr' ? 'Votre session sera terminée et toutes les données de session seront effacées.' :
               language === 'de' ? 'Ihre Sitzung wird beendet und alle Sitzungsdaten werden gelöscht.' :
               language === 'zh' ? '您的会话将结束，所有会话数据将被删除。' : 'Your session will end and all session data will be cleared.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {language === 'pt' ? 'Cancelar' :
               language === 'es' ? 'Cancelar' :
               language === 'fr' ? 'Annuler' :
               language === 'de' ? 'Abbrechen' :
               language === 'zh' ? '取消' : 'Cancel'}
            </AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              if (isAudioEnabled) {
                playNotification();
              }
              setShowExitConfirmation(false);
              handleExitHospitalityMode();
            }}>
              {language === 'pt' ? 'Sair' :
               language === 'es' ? 'Salir' :
               language === 'fr' ? 'Quitter' :
               language === 'de' ? 'Beenden' :
               language === 'zh' ? '退出' : 'Exit'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Senior Check-in Modal */}
      <SeniorCheckinModal
        open={showCheckinModal}
        onOpenChange={setShowCheckinModal}
        seniorId={seniorProfileId}
        language={language}
        onComplete={() => {
          const thankYou: Record<string, string> = {
            pt: 'Obrigada pelo check-in! Vamos continuar a cuidar de si.',
            en: 'Thank you for checking in! Let\'s continue taking care of you.',
            es: '¡Gracias por el check-in! Sigamos cuidando de usted.',
            fr: 'Merci pour le check-in ! Continuons à prendre soin de vous.',
            de: 'Danke für den Check-in! Lassen Sie uns weiterhin für Sie sorgen.',
            zh: '感谢您的签到！让我们继续照顾您。',
          };
          const msg = thankYou[language] || thankYou.pt;
          addNinaMessage(msg);
          if (isAudioEnabled) {
            speak(msg, language);
          }
        }}
      />

      {/* Senior Profile Setup Modal */}
      <SeniorProfileSetup
        open={showProfileSetup}
        onOpenChange={setShowProfileSetup}
        language={language}
        onComplete={() => {
          setShowProfileSetup(false);
          // Show check-in after profile is created
          setTimeout(() => setShowCheckinModal(true), 500);
        }}
      />

      {/* Projector Components */}
      <SceneSelector open={showSceneSelector} onOpenChange={setShowSceneSelector} />
      {isProjectorActive && (
        <ProjectorOverlayErrorBoundary
          onClose={() => {
            closeProjector();
            setShowSceneSelector(false);
          }}
        >
          <ProjectorOverlay />
        </ProjectorOverlayErrorBoundary>
      )}
    </div>
  );
}

// Main export with ProjectorProvider wrapper
export default function Index() {
  return (
    <ProjectorProvider>
      <IndexContent />
    </ProjectorProvider>
  );
}
