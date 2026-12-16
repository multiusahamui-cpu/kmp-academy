
import React, { useState, useEffect } from 'react';
import { Layout } from './components/Layout';
import { RoleSwitcher } from './components/RoleSwitcher';
import { UserRole, CartItem, Course, CourseType, WishlistItem, toUserRole } from './types'; 
import LandingPage from './views/LandingPage';
import Dashboard from './views/Dashboard';
import AppSettings from './views/admin/AppSettings';
import LegalManager from './views/admin/LegalManager';
import PayoutManager from './views/admin/PayoutManager';
import KycManager from './views/admin/KycManager';
import PayoutMine from './views/PayoutMine';
import LegalGate from './components/LegalGate';
import UserManagement from './views/admin/UserManagement';
import CronManager from './views/admin/CronManager';
import ProposalManager from './views/admin/ProposalManager';
import SystemConfig from './views/admin/SystemConfig';
import FinanceDashboard from './views/admin/FinanceDashboard';
import AiUsageDashboard from './views/admin/AiUsageDashboard';
import CategoryManager from './views/admin/CategoryManager'; 
import HelpdeskTickets from './views/admin/HelpdeskTickets';
import Support from './views/Support';
import StudentClasses from './views/StudentClasses';
import AccountDeletions from './views/admin/AccountDeletions';
import PaymentVerification from './views/admin/PaymentVerification';
import CourseReviews from './views/admin/CourseReviews';
import VerifyCertificate from './views/VerifyCertificate';
import TalentHub from './views/TalentHub';
import ArchivedAccounts from './views/admin/ArchivedAccounts';
import CourseCreator from './views/creator/CourseCreator';
import ClassRoom from './views/mentor/ClassRoom';
import ContentExplorer from './views/mentor/ContentExplorer';
import StudentCatalog from './views/student/StudentCatalog';
import NodeTopUp from './views/NodeTopUp';
import StudioLapak from './views/creator/StudioLapak';
import Studio from './views/creator/Studio';
import WritingStandard from './views/creator/WritingStandard';
import { onNavigate, takeNextView } from './services/navigate';
import HrPartner from './views/HrPartner';
import HrPartnerReview from './views/admin/HrPartnerReview';
import MyDailyBonus from './views/MyDailyBonus';
import BonusWithdrawal from './views/BonusWithdrawal';
import NodeTopupVerification from './views/admin/NodeTopupVerification';
import NodeBonusWithdrawals from './views/admin/NodeBonusWithdrawals';
import NodeRuleManager from './views/admin/NodeRuleManager';
import NodeTreeManager from './views/admin/NodeTreeManager';
import NodeNetwork from './views/NodeNetwork';
import WalletSettings from './views/settings/WalletSettings';
import ProfileSettings from './views/settings/ProfileSettings';
import DirectorDashboard from './views/director/DirectorDashboard'; 
import PartnerGovernance from './views/director/PartnerGovernance';
import QualityControl from './views/director/QualityControl'; 
import StrategicReport from './views/director/StrategicReport'; 
import AuthModal from './components/AuthModal'; 
import DigitalcoopSso from './views/DigitalcoopSso';
import LearningRoom from './components/LearningRoom';
import { authApi, userApi } from './services/api'; // Import API Service
import { usePublicConfig } from './services/publicConfig';
import { toast } from './services/toast';

// Switcher role (alat pengembangan) dinonaktifkan sementara, tidak dibuang.
// Aktifkan lagi di lokal dengan VITE_SHOW_ROLE_SWITCHER=true di .env lalu `pnpm dev:client`.
// Tidak pernah aktif di build produksi (import.meta.env.DEV = false).
const SHOW_ROLE_SWITCHER =
  import.meta.env.DEV && import.meta.env.VITE_SHOW_ROLE_SWITCHER === 'true';

// Sesi disimpan di server (cookie httpOnly + Redis). Keluar = hapus sesi di server.
const endServerSession = () => {
  authApi.logout().catch(() => {
    // gagal menghubungi server: cookie tetap kedaluwarsa sesuai masa berlakunya
  });
};

// Token lama (versi sebelum sesi Redis) tidak dipakai lagi; bersihkan sisa di browser.
try {
  localStorage.removeItem('kodman_token');
} catch {
  // penyimpanan browser tidak tersedia
}

const App: React.FC = () => {
  const [currentRole, setCurrentRole] = useState<UserRole>(UserRole.PUBLIC);
  const [currentView, setCurrentView] = useState<string>('dashboard');
  useEffect(() => onNavigate(setCurrentView), []);
  
  // Konfigurasi publik dari server (pengumuman, maintenance, auto-logout, dll.)
  const publicConfig = usePublicConfig();

  // Auth Modal State
  const [isAuthModalOpen, setAuthModalOpen] = useState(false);
  // Pesan untuk form login (mis. setelah auto-logout)
  const [authNotice, setAuthNotice] = useState('');
  // Sesi tersimpan sedang diperiksa ke server (saat halaman dimuat ulang)
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);
  // Masuk dari digitalcoop.id: academy.digitalcoop.id/sso#t=<tiket>
  const [ssoMode, setSsoMode] = useState<boolean>(() => window.location.pathname === '/sso');
  // Industry Hub publik: /talent dan /talent/<slug>
  const [talentMode, setTalentMode] = useState<boolean>(() => /^\/talent(\/|$)/.test(window.location.pathname));
  // Halaman publik pemeriksaan sertifikat: /verify?no=KMPA-2026-XXXXXXXX
  const [verifyMode, setVerifyMode] = useState<boolean>(() => window.location.pathname === '/verify');

  // Global State (Cart & Wishlist)
  const [cartItems, setCartItems] = useState<CartItem[]>([]);
  const [isCartOpen, setCartOpen] = useState(false);
  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>([]);
  
  // Learning State
  const [activeLearningCourseId, setActiveLearningCourseId] = useState<string | null>(null);

  // --- EFFECT: Pulihkan sesi dari cookie; role selalu diambil dari server ---
  useEffect(() => {
    let cancelled = false;
    authApi.getProfile()
      .then((res) => {
        if (cancelled) return;
        const role = toUserRole(res.data?.data?.role);
        if (role) {
          setCurrentRole(role);
          setCurrentView(takeNextView() ?? 'dashboard');
        }
      })
      .catch(() => {
        // Tidak ada sesi (401) atau server tak terjangkau: tetap sebagai pengunjung.
      })
      .finally(() => {
        if (!cancelled) setIsRestoringSession(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // --- EFFECT: Load Wishlist from DB when User logs in ---
  useEffect(() => {
    if (currentRole !== UserRole.PUBLIC) {
      loadWishlistData();
    } else {
      setWishlistItems([]); // Clear on logout
    }
  }, [currentRole]);

  const loadWishlistData = async () => {
    try {
      const items = await userApi.getWishlist();
      setWishlistItems(items);
    } catch (error) {
      console.error("Failed to load wishlist from DB", error);
    }
  };

  const handleRoleChange = (role: UserRole) => {
    setCurrentRole(role);
    if (role === UserRole.PUBLIC) {
      setCurrentView('landing');
      setCartItems([]);
      setWishlistItems([]);
      endServerSession();
    } else {
      setCurrentView(takeNextView() ?? 'dashboard');
    }
  };

  // --- EFFECT: Auto-logout saat diam (Konfigurasi Sistem: auto_logout_minutes; 0 = nonaktif) ---
  const autoLogoutMinutes = publicConfig.autoLogoutMinutes;
  useEffect(() => {
    if (currentRole === UserRole.PUBLIC || !(autoLogoutMinutes > 0)) return;
    let timer: ReturnType<typeof setTimeout>;
    const logoutForIdle = () => {
      endServerSession();
      setCurrentRole(UserRole.PUBLIC);
      setCurrentView('landing');
      setCartItems([]);
      setAuthNotice(`Anda keluar otomatis karena tidak ada aktivitas selama ${autoLogoutMinutes} menit.`);
      setAuthModalOpen(true);
    };
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(logoutForIdle, autoLogoutMinutes * 60 * 1000);
    };
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const;
    events.forEach((name) => window.addEventListener(name, resetTimer, { passive: true }));
    resetTimer();
    return () => {
      clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, resetTimer));
    };
  }, [currentRole, autoLogoutMinutes]);

  // Cart Functions (Local State for now, could be API based too)
  const addToCart = (course: Course) => {
    setCartItems(prev => {
      const existing = prev.find(item => item.courseId === course.id);
      if (existing) {
        setCartOpen(true);
        return prev;
      }
      setCartOpen(true);
      return [...prev, {
        courseId: course.id,
        title: course.title,
        price: course.price,
        thumbnail: course.thumbnail,
        type: course.type,
        qty: 1
      }];
    });
  };

  const removeFromCart = (id: string) => {
    setCartItems(prev => prev.filter(item => item.courseId !== id));
  };

  const updateCartQty = (id: string, delta: number) => {
    setCartItems(prev => prev.map(item => {
      if (item.courseId === id) {
        const newQty = Math.max(1, item.qty + delta);
        return { ...item, qty: newQty };
      }
      return item;
    }));
  };

  // --- Wishlist Functions (INTEGRATED WITH API) ---
  const toggleWishlist = async (course: Course) => {
    // 1. Optimistic Update (UI updates immediately)
    const isExist = wishlistItems.some(w => w.courseId === course.id);
    let newItems = [...wishlistItems];
    
    if (isExist) {
        newItems = newItems.filter(w => w.courseId !== course.id);
    } else {
        newItems.push({
            courseId: course.id,
            title: course.title,
            price: course.price,
            thumbnail: course.thumbnail,
            addedAt: new Date().toLocaleDateString('id-ID')
        });
    }
    setWishlistItems(newItems);

    // 2. Call API in background
    try {
       await userApi.toggleWishlist(course.id);
       // Optional: Reload to sync server timestamp
       // await loadWishlistData(); 
    } catch (error) {
       console.error("Failed to sync wishlist", error);
       // Revert on error could be implemented here
       toast.error("Gagal menyimpan wishlist ke server.");
       loadWishlistData(); // Revert to server state
    }
  };

  const moveToCart = async (item: WishlistItem) => {
     // 1. Call API to remove from wishlist DB
     try {
       await userApi.toggleWishlist(item.courseId);
       
       // 2. Update Local State
       setWishlistItems(prev => prev.filter(w => w.courseId !== item.courseId));
       
       // 3. Add to Cart Local
       const cartItem: CartItem = {
          courseId: item.courseId,
          title: item.title,
          price: item.price,
          thumbnail: item.thumbnail,
          type: CourseType.MANDIRI,
          qty: 1
       };
       
       setCartItems(prev => {
          const existing = prev.find(ci => ci.courseId === item.courseId);
          if (existing) return prev;
          return [...prev, cartItem];
       });
       setCartOpen(true);

     } catch (err) {
       console.error("Move to cart error", err);
     }
  };

  const removeFromWishlist = async (id: string) => {
     try {
       await userApi.toggleWishlist(id);
       setWishlistItems(prev => prev.filter(item => item.courseId !== id));
     } catch (err) {
       console.error("Remove wishlist error", err);
     }
  };

  // Learning Functions
  const handleOpenLearning = (courseId: string) => {
     setActiveLearningCourseId(courseId);
     setCurrentView('learning-room');
  };

  const renderContent = () => {
    if (talentMode) {
      return (
        <TalentHub
          onHome={() => {
            window.history.replaceState(null, '', '/');
            setTalentMode(false);
          }}
        />
      );
    }

    if (verifyMode) {
      return (
        <VerifyCertificate
          initialSerial={new URLSearchParams(window.location.search).get('no') ?? ''}
          onHome={() => {
            window.history.replaceState(null, '', '/');
            setVerifyMode(false);
          }}
        />
      );
    }

    if (ssoMode) {
      const selesai = () => {
        window.history.replaceState(null, '', '/');
        setSsoMode(false);
      };
      return (
        <DigitalcoopSso
          onDone={(role) => {
            selesai();
            handleRoleChange(role);
          }}
          onCancel={() => {
            selesai();
            setAuthModalOpen(true);
          }}
        />
      );
    }

    if (isRestoringSession) {
      return <div className="p-8 text-center text-gray-500">Memuat sesi...</div>;
    }

    if (currentRole === UserRole.PUBLIC) {
      return (
        <>
          <LandingPage onRegister={() => setAuthModalOpen(true)} />
          <AuthModal 
            isOpen={isAuthModalOpen} 
            onClose={() => {
              setAuthModalOpen(false);
              setAuthNotice('');
            }}
            onAuthSuccess={handleRoleChange}
            notice={authNotice}
          />
        </>
      );
    }

    if (currentView === 'learning-room' && activeLearningCourseId) {
       return (
         <LearningRoom 
            courseId={activeLearningCourseId} 
            onBack={() => setCurrentView('dashboard')} 
         />
       );
    }

    switch (currentView) {
      case 'dashboard':
        if (currentRole === UserRole.DIRECTOR) return <DirectorDashboard />;
        return <Dashboard 
                  role={currentRole} 
                  onNavigate={setCurrentView} 
                  onOpenLearning={handleOpenLearning}
                  wishlistItems={wishlistItems}
               />;
      
      case 'profile':
        return <ProfileSettings currentRole={currentRole} />;

      case 'profile-notifications':
        return <ProfileSettings key="notif" currentRole={currentRole} initialTab="notifications" />;

      // Director
      case 'partner-governance':
         return <PartnerGovernance />;
      case 'quality-control':
         return <QualityControl />;
      case 'strategic-report':
         return <StrategicReport />;
      case 'communication':
         return <DirectorDashboard />;

      // Admin
      case 'system-config':
        // Menu hanya ada untuk Superadmin; server juga menolak role lain.
        if (currentRole !== UserRole.SUPERADMIN) return <Dashboard role={currentRole} />;
        return <SystemConfig />;
      case 'settings':
        return <AppSettings />;
      case 'policy':
        return <LegalManager canPublish={currentRole === UserRole.DIRECTOR} />;
      case 'users':
        return <UserManagement />;
      case 'course-reviews':
        return currentRole === UserRole.ADMIN_SYSTEM || currentRole === UserRole.DIRECTOR ? <CourseReviews /> : <Dashboard role={currentRole} />;
      case 'payment-verification':
        return <PaymentVerification />;
      case 'account-deletions':
        return <AccountDeletions />;
      case 'archived-accounts':
        return <ArchivedAccounts />;
      case 'cron':
        return <CronManager />;
      case 'finance':
        return <FinanceDashboard />;
      case 'ai-usage':
        return currentRole === UserRole.ADMIN_SYSTEM || currentRole === UserRole.SUPERADMIN ? <AiUsageDashboard /> : <Dashboard role={currentRole} />;
      case 'categories':
        return <CategoryManager />; 
      case 'kyc-review':
        return <KycManager />;
      case 'payouts':
        return <PayoutManager role={currentRole === UserRole.DIRECTOR ? 'DIRECTOR' : 'ADMIN_SYSTEM'} />;
      case 'my-payouts':
        return <PayoutMine />;
      case 'proposals':
        return <ProposalManager />;
      case 'classes':
        return <StudentClasses />;
      case 'support':
        return <Support />;
      case 'helpdesk':
        return <HelpdeskTickets />;

      // Creator
      case 'my-courses':
        return <CourseCreator />;
      case 'create-course':
        return <CourseCreator isCreateMode />;
      case 'studio-lapak':
        return <StudioLapak onOpenStudio={() => setCurrentView('studio')} onBuyVoucher={() => setCurrentView('node-topup')} />;
      case 'hr-partner':
        return <HrPartner />;
      case 'hr-partner-review':
        return <HrPartnerReview />;
      case 'writing-standard':
        return <WritingStandard />;
      case 'studio':
        return <Studio onOpenLapak={() => setCurrentView('studio-lapak')} onOpenCourses={() => setCurrentView('my-courses')} />;
      
      // Wallet
      case 'wallet':
        return <WalletSettings role={currentRole} />;

      // Mentor
      case 'my-classes':
        return <ClassRoom />;
      case 'explore-content':
        return <ContentExplorer />;

      // Student
      case 'enrolled':
        return <StudentCatalog enrolledOnly onOpenLearning={handleOpenLearning} />;
      case 'catalog':
        return <StudentCatalog 
                  addToCart={addToCart} 
                  onToggleWishlist={toggleWishlist}
                  wishlistItems={wishlistItems}
               />;

      // Program Node (anggota)
      case 'node-topup':
        return <NodeTopUp onNavigate={setCurrentView} />;
      case 'daily-bonus':
        return <MyDailyBonus />;
      case 'node-network':
        return <NodeNetwork />;
      case 'bonus-withdrawal':
        return <BonusWithdrawal />;
      // Program Node (admin)
      case 'node-topup-verif':
        return currentRole === UserRole.ADMIN_SYSTEM || currentRole === UserRole.SUPERADMIN ? <NodeTopupVerification /> : <Dashboard role={currentRole} />;
      case 'node-withdrawals':
        return currentRole === UserRole.ADMIN_SYSTEM || currentRole === UserRole.SUPERADMIN ? <NodeBonusWithdrawals /> : <Dashboard role={currentRole} />;
      case 'node-rules':
        return currentRole === UserRole.SUPERADMIN ? <NodeRuleManager /> : <Dashboard role={currentRole} />;
      case 'node-tree':
        return currentRole === UserRole.SUPERADMIN ? <NodeTreeManager /> : <Dashboard role={currentRole} />;

      default:
        return <Dashboard role={currentRole} />;
    }
  };

  const showMaintenanceBanner = publicConfig.maintenanceMode;
  const showAnnouncement = !showMaintenanceBanner && publicConfig.announcementText.trim() !== '';

  return (
    <>
      {currentView === 'learning-room' ? (
         renderContent()
      ) : (
        <div className="flex flex-col h-screen overflow-hidden">
          {showMaintenanceBanner && (
            <div role="status" className="bg-amber-500 text-amber-950 text-sm font-bold text-center px-4 py-2 shrink-0">
              {currentRole === UserRole.SUPERADMIN ? 'Mode maintenance AKTIF. Pengguna lain melihat: ' : ''}
              {publicConfig.maintenanceMessage}
            </div>
          )}
          {showAnnouncement && (
            <div role="status" className="bg-digitalcoop-700 text-white text-sm text-center px-4 py-2 shrink-0">
              {publicConfig.announcementText}
            </div>
          )}
        <Layout 
          currentRole={currentRole} 
          onRoleChange={handleRoleChange}
          onNavigate={setCurrentView}
          currentView={currentView}
          // Cart Props
          cartItems={cartItems}
          isCartOpen={isCartOpen}
          setCartOpen={setCartOpen}
          removeFromCart={removeFromCart}
          updateCartQty={updateCartQty}
          // Wishlist Props
          wishlistItems={wishlistItems}
          onMoveToCart={moveToCart}
          onRemoveFromWishlist={removeFromWishlist}
          // Auth Props
          onOpenAuth={() => setAuthModalOpen(true)}
        >
          {renderContent()}
        </Layout>
        </div>
      )}
      <LegalGate role={currentRole} onLogout={() => handleRoleChange(UserRole.PUBLIC)} />
      {SHOW_ROLE_SWITCHER && (
        <RoleSwitcher currentRole={currentRole} onChange={handleRoleChange} />
      )}
    </>
  );
};

export default App;
