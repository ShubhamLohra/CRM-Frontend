import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import PersonsList from './pages/PersonsList';
import ActivitiesList from './pages/ActivitiesList';
import PersonDetail from './pages/PersonDetail';
import Pipelines from './pages/Pipelines';
import Teams from './pages/Teams';
import Deals from './pages/Deals';
import DealDetail from './pages/DealDetail';
import Organizations from './pages/Organizations';
import OrganizationDetail from './pages/OrganizationDetail';
import Users from './pages/Users';
import CalendarPage from './pages/Calendar';
import Login from './pages/Login';
import AppLayout from './components/AppLayout';
import PageTitle from './components/PageTitle';
import { PageAccessProvider } from './contexts/PageAccessContext';
import { RequirePageAccess } from './components/RequirePageAccess';
import { getStoredToken, getStoredUser } from './utils/authToken';
import { isPresalesRole, resolveRoleDashboardRoute } from './utils/roleRoutes';
import './App.css';
import AcceptInvitation from './pages/AcceptInvitation';
import ResetPassword from './pages/ResetPassword';
import SalesDashboard from './pages/SalesDashboard';
import CategoryManagerDashboard from './pages/CategoryManagerDashboard';
import BrideDetails from './pages/BrideDetails';
import PreSalesDashboard from './pages/PreSalesDashboard';
import AdminDashboard from './pages/AdminDashboard';
import Targets from './pages/Targets';
import TargetUserDetail from './pages/TargetUserDetail';
import DealSourceReport from './pages/DealSourceReport';
import DealSubSourceReport from './pages/DealSubSourceReport';
import DealStatusReport from './pages/DealStatusReport';
import DealLostReasonReport from './pages/DealLostReasonReport';
import DealDurationReport from './pages/DealDurationReport';
import PreSalesTargetUserDetail from './pages/PreSalesTargetUserDetail';
import PageAccessManagement from './pages/PageAccessManagement';

function RequireAuth({ children }: { children: JSX.Element }) {
  const location = useLocation();
  const token = getStoredToken();
  
  if (!token) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return children;
}

function RequireRole({ children, blockedRoles }: { children: JSX.Element; blockedRoles?: string[] }) {
  const location = useLocation();
  const user = getStoredUser();
  const userRole = user?.role;

  // If blockedRoles is specified, check if user's role should be blocked
  if (blockedRoles && userRole) {
    const isBlocked = blockedRoles.some(blockedRole => {
      if (isPresalesRole(blockedRole) && isPresalesRole(userRole)) {
        return true;
      }
      const blockedRoleUpper = blockedRole.toUpperCase();
      const userRoleUpper = userRole.toUpperCase();
      return blockedRoleUpper === userRoleUpper;
    });

    if (isBlocked) {
      // Redirect to user's dashboard or default to deals
      const dashboardRoute = resolveRoleDashboardRoute(userRole) || '/deals';
      return <Navigate to={dashboardRoute} replace state={{ from: location }} />;
    }
  }

  return children;
}

function RequireAdmin({ children }: { children: JSX.Element }) {
  const location = useLocation();
  const user = getStoredUser();
  const userRole = user?.role?.toUpperCase();
  if (userRole !== 'ADMIN') {
    const redirectTo = resolveRoleDashboardRoute(user?.role) || '/deals';
    return <Navigate to={redirectTo} replace state={{ from: location }} />;
  }
  return children;
}

// Unused components - kept for potential future use
// function RequireGuest({ children }: { children: JSX.Element }) {
//   const token = getStoredToken();
//   if (token) {
//     return <Navigate to="/persons" replace />;
//   }
//   return children;
// }

// function RoleAwareHome() {
//   const storedUser = getStoredUser();
//   const dashboardRoute = resolveRoleDashboardRoute(storedUser?.role);
//   if (dashboardRoute && dashboardRoute !== '/') {
//     return <Navigate to={dashboardRoute} replace />;
//   }
//   return <PersonsList />;
// }

function App() {
  return (
    <BrowserRouter>
      <PageAccessProvider>
        <PageTitle />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/accept-invitation" element={<AcceptInvitation />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route
            element={(
              <RequireAuth>
                <AppLayout />
              </RequireAuth>
            )}
          >
            {/* Root redirect */}
            <Route path="/" element={<Navigate to="/deals" replace />} />
            
            {/* Individual page routes */}
            <Route 
              path="/persons" 
              element={
                <RequirePageAccess pageName="persons">
                  <PersonsList />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/persons/:id" 
              element={
                <RequirePageAccess pageName="persons">
                  <PersonDetail />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/activities" 
              element={
                <RequirePageAccess pageName="activities">
                  <ActivitiesList />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/pipelines" 
              element={
                <RequireAdmin>
                  <RequirePageAccess pageName="pipelines">
                    <Pipelines />
                  </RequirePageAccess>
                </RequireAdmin>
              } 
            />
            <Route 
              path="/teams" 
              element={
                <RequirePageAccess pageName="teams">
                  <RequireRole blockedRoles={['PRESALES', 'PRE_SALES', 'PRE-SALES']}>
                    <Teams />
                  </RequireRole>
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/calendar" 
              element={
                <RequirePageAccess pageName="calendar">
                  <CalendarPage />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/organizations" 
              element={
                <RequirePageAccess pageName="organizations">
                  <RequireRole blockedRoles={['PRESALES', 'PRE_SALES', 'PRE-SALES']}>
                    <Organizations />
                  </RequireRole>
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/organizations/:id" 
              element={
                <RequirePageAccess pageName="organizations">
                  <RequireRole blockedRoles={['PRESALES', 'PRE_SALES', 'PRE-SALES']}>
                    <OrganizationDetail />
                  </RequireRole>
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/deals" 
              element={
                <RequirePageAccess pageName="deals">
                  <Deals />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/deals/:id" 
              element={
                <RequirePageAccess pageName="deals">
                  <DealDetail />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/users" 
              element={
                <RequirePageAccess pageName="users">
                  <RequireRole blockedRoles={['PRESALES', 'PRE_SALES', 'PRE-SALES', 'SALES']}>
                    <Users />
                  </RequireRole>
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/targets" 
              element={
                <RequirePageAccess pageName="targets">
                  <Targets />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/targets/users/:userId" 
              element={
                <RequirePageAccess pageName="targets">
                  <TargetUserDetail />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/targets/pre-sales/:userId" 
              element={
                <RequirePageAccess pageName="targets">
                  <PreSalesTargetUserDetail />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/reports/deal-source" 
              element={
                <RequirePageAccess pageName="reports_deal_source">
                  <DealSourceReport />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/reports/deal-sub-source" 
              element={
                <RequirePageAccess pageName="reports_deal_sub_source">
                  <DealSubSourceReport />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/reports/deal-status" 
              element={
                <RequirePageAccess pageName="reports_deal_status">
                  <DealStatusReport />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/reports/deal-lost-reason" 
              element={
                <RequirePageAccess pageName="reports_deal_lost_reason">
                  <DealLostReasonReport />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/reports/deal-duration" 
              element={
                <RequirePageAccess pageName="reports_deal_duration">
                  <DealDurationReport />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/dashboard/sales" 
              element={
                <RequirePageAccess pageName="dashboard_sales">
                  <SalesDashboard />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/dashboard/category-manager" 
              element={
                <RequirePageAccess pageName="dashboard_category_manager">
                  <CategoryManagerDashboard />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/dashboard/pre-sales" 
              element={
                <RequirePageAccess pageName="dashboard_pre_sales">
                  <PreSalesDashboard />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/dashboard/admin" 
              element={
                <RequirePageAccess pageName="dashboard_admin">
                  <AdminDashboard />
                </RequirePageAccess>
              } 
            />
            <Route 
              path="/bride-details" 
              element={(
                <RequireRole blockedRoles={['PRESALES', 'PRE_SALES', 'PRE-SALES', 'SALES']}>
                  <BrideDetails />
                </RequireRole>
              )} 
            />
            <Route 
              path="/page-access" 
              element={
                <RequirePageAccess pageName="page_access_management">
                  <PageAccessManagement />
                </RequirePageAccess>
              } 
            />
            
            {/* Catch all for protected routes - redirect to deals if route not found */}
            <Route path="*" element={<Navigate to="/deals" replace />} />
          </Route>
        </Routes>
      </PageAccessProvider>
    </BrowserRouter>
  );
}

export default App;

