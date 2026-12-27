import { CreditCard } from "lucide-react";
import { LoginScreen } from "@wearemobi/satellite";
import { fetchCashiers, loginWithPin, resolveTenantId } from "../../lib/api";
import { useAuthStore } from "../../store/auth";

export const PAY_ROLES = ["CASHIER", "ADMIN"] as const;

export default function PayLoginScreen() {
  const login = useAuthStore((state) => state.login);
  return (
    <LoginScreen
      icon={<CreditCard className="size-10" strokeWidth={1.75} aria-hidden="true" />}
      title="Payments"
      subtitle="Terminal de caja y pagos"
      operatorsAriaLabel="Cajeros autorizados"
      accentColor="retail"
      allowedRoles={[...PAY_ROLES]}
      tenantId={resolveTenantId()}
      fetchCashiers={fetchCashiers}
      loginWithPin={loginWithPin}
      onLoginSuccess={login}
    />
  );
}
