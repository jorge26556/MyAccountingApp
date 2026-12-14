import Plan from './components/Plan';
import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { AlertCircle, Plus, TrendingDown, TrendingUp, ChartNoAxesCombined } from 'lucide-react';

import FiltersBar from './components/FiltersBar';
import KpiCard from './components/KpiCard';
import PeriodSelector from './components/PeriodSelector';
import SettingsPanel from './components/SettingsPanel';
import TopNav from './components/TopNav';
import TransactionModal from './components/TransactionModal';
import type { CompraInput, TransferInput } from './components/TransactionModal';
import SyncBanner from './components/SyncBanner';
import TransactionsTable from './components/TransactionsTable';
import GoalsPanel from './components/GoalsPanel';
import MesEnCurso from './components/MesEnCurso';
import SaldoHero from './components/SaldoHero';
import AgendaPanel from './components/AgendaPanel';
import BudgetsPanel from './components/BudgetsPanel';
import AccountMenu from './components/AccountMenu';
import DeudasPanel from './components/DeudasPanel';
import DeudasResumen from './components/DeudasResumen';
import DeudaModal from './components/DeudaModal';
import type { MovimientoInput, NuevaDeudaInput } from './components/DeudaModal';
import RefreshButton from './components/RefreshButton';
import ListasPanel from './components/ListasPanel';
import ListaDetalle, { type NuevoItemInput } from './components/ListaDetalle';
import type { TerminarCompraInput } from './components/TerminarCompraModal';

// recharts pesa mas que todo el resto de la app junta. Cargarlo aparte deja que
// las vistas de transacciones y configuracion no lo descarguen nunca.
const DashboardCharts = lazy(() => import('./components/DashboardCharts'));
import Auth from './components/Auth';
import ResetPassword from './components/ResetPassword';
import { errorMessage, useToast } from './lib/toast';

import { supabase } from './lib/supabase';
import { applyFilters, computeKpis, previousPeriod, resolvePeriod } from './lib/kpis';
import { EMPTY_FILTERS } from './lib/filters';
import { disponibleDelMes, estadoPresupuestos, proyeccionCierreMes } from './lib/analytics';
import { construirAgenda } from './lib/agenda';
import {
  cuentasActivas,
  movimientosSinCuenta,
  saldoTotal,
  saldosPorCuenta,
  soloIngresosYGastos,
} from './lib/accounts';
import { formatCurrency, formatPercent } from './lib/format';
import { fetchAccess, fetchUsuarios, olvidarAccesos, setAprobado } from './services/access';
import type { Acceso, UsuarioAdmin } from './services/access';
import PendingApproval from './components/PendingApproval';
import { downloadCsv } from './lib/csv';
import { toDateString, today, toMonthKey } from './lib/dates';
import {
  contarPendientesDeSincronizar,
  createCategory,
  createSavingsGoal,
  createTransaction,
  createTransactionsBulk,
  deleteCategory,
  deleteSavingsGoal,
  deleteTransaction,
  fetchCategories,
  fetchSavingsGoals,
  fetchTransactions,
  hayColumnasDeCuotas,
  renameCategory,
  sincronizarPendientes,
  updateSavingsGoal,
  updateTransaction,
} from './services/api';
import { createCompraACuotas, cuotasDisponibles, deleteCompra } from './services/cuotas';
import {
  createDebt,
  deleteDebt,
  fetchDebts,
  registrarMovimientoDeDeuda,
  updateDebt,
} from './services/deudas';
import { borrarRecibo, recibosDisponibles, subirRecibo } from './services/recibos';
import { resumenDeudas, type EstadoDeuda } from './lib/deudas';
import type { CambiosItem } from './lib/listas';
import {
  actualizarItem,
  actualizarLista,
  borrarCopiaListas,
  borrarItem,
  borrarLista,
  cambiosListasPendientes,
  completarLista,
  crearItem,
  crearLista,
  fetchListas,
  sincronizarListas,
  type ResultadoListas,
} from './services/listas';
import { actualizarBadge } from './lib/badge';
import { borrarSnapshots, estaEnLinea, guardarSnapshot, leerSnapshot } from './lib/offline';
import {
  createAccount,
  createTransfer,
  deleteAccount,
  deleteTransfer,
  fetchAccounts,
  updateAccount,
} from './services/accounts';
import {
  createRecurring,
  deleteBudget,
  deleteRecurring,
  fetchBudgets,
  fetchRecurring,
  generarRecurrentesPendientes,
  toggleRecurring,
  upsertBudget,
  type Budget,
  type RecurringTransaction,
} from './services/extras';
import type {
  Account,
  AccountType,
  Category,
  DashboardFilters,
  Debt,
  SavingsGoal,
  ShoppingItem,
  ShoppingList,
  Transaction,
} from './types';

type ModalState =
  | null
  | { mode: 'create' }
  | { mode: 'edit'; tx: Transaction }
  | { mode: 'repeat'; tx: Transaction };

/** El modal de deudas: crear una nueva, o abonar / prestar mas en una existente. */
type DeudaModalState =
  | null
  | { modo: 'nueva' }
  | { modo: 'movimiento'; estado: EstadoDeuda; operacion: 'original' | 'abono' };

const App: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();

  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [recoveringPassword, setRecoveringPassword] = useState(false);

  /**
   * Aprobacion de la cuenta. `null` mientras no se sabe: hasta que se resuelve
   * no se pide ni un dato, porque para una cuenta pendiente la RLS los rechaza
   * todos y lo unico que se conseguiria es una pantalla de errores.
   */
  const [acceso, setAcceso] = useState<Acceso | null>(null);
  const [usuarios, setUsuarios] = useState<UsuarioAdmin[]>([]);

  const [data, setData] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [budgetsDisponibles, setBudgetsDisponibles] = useState(false);
  const [recurrentes, setRecurrentes] = useState<RecurringTransaction[]>([]);
  const [recurrentesDisponibles, setRecurrentesDisponibles] = useState(false);
  const [cuentas, setCuentas] = useState<Account[]>([]);
  const [hayCuentas, setHayCuentas] = useState(false);
  const [hayCuotas, setHayCuotas] = useState(false);
  const [deudas, setDeudas] = useState<Debt[]>([]);
  const [hayDeudas, setHayDeudas] = useState(false);
  const [listas, setListas] = useState<ShoppingList[]>([]);
  const [listaItems, setListaItems] = useState<ShoppingItem[]>([]);
  const [hayListas, setHayListas] = useState(false);
  /** Cambios de listas hechos sin señal que esperan subir. */
  const [cambiosListas, setCambiosListas] = useState(0);
  const [hayRecibos, setHayRecibos] = useState(false);
  const [deudaModal, setDeudaModal] = useState<DeudaModalState>(null);
  const [loading, setLoading] = useState(true);
  /**
   * true hasta que termina la PRIMERA carga de datos. No sirve `loading`: se
   * apaga mientras se comprueba el acceso, antes de pedir nada, y las rutas
   * de Lista y Deudas redirigian al Inicio al recargar la pagina porque en
   * ese instante `hayListas` y `hayDeudas` todavia eran false.
   */
  const [cargaInicial, setCargaInicial] = useState(true);
  const [error, setError] = useState<string | null>(null);

  /**
   * Refresco a peticion del usuario. Va aparte de `loading` porque ese levanta
   * la pantalla completa de "Cargando tus finanzas...": correcto al arrancar,
   * insufrible cada vez que tocas "Actualizar".
   */
  const [refrescando, setRefrescando] = useState(false);
  const [ultimaActualizacion, setUltimaActualizacion] = useState<Date | null>(null);

  /* ── Estado de conexion y cola de pendientes ── */
  const [enLinea, setEnLinea] = useState(estaEnLinea);
  const [porSincronizar, setPorSincronizar] = useState(0);
  const [desdeCache, setDesdeCache] = useState(false);

  /**
   * Borrados en marcha, esperando la ventana de "Deshacer".
   *
   * Se guardan en un ref y no en estado: cambiarlos no debe re-renderizar nada,
   * y si el componente se re-renderiza entre medias el temporizador tiene que
   * seguir siendo el mismo.
   */
  const borradosEnEspera = useRef(new Map<string, number>());

  /**
   * `repeat` copia los datos de un movimiento existente pero crea uno nuevo.
   * Antes el estado era `null | 'create' | Transaction`, que no podia expresar
   * "es una copia, no una edicion".
   */
  const [modalState, setModalState] = useState<ModalState>(null);
  const [filters, setFilters] = useState<DashboardFilters>(EMPTY_FILTERS);

  /* ─────────────────────────────── sesion ─────────────────────────────── */

  useEffect(() => {
    /**
     * `getSession()` lee la sesion de localStorage sin preguntarle al servidor,
     * asi que un JWT sigue pareciendo valido hasta que expira aunque la cuenta
     * ya no exista. Sin esta comprobacion, borrar la cuenta desde otro
     * dispositivo dejaba la app "abierta" mostrando errores raros de llave
     * foranea en vez de volver al login.
     *
     * `getUser()` si va al servidor. Es una sola peticion al arrancar, no en
     * cada operacion.
     */
    supabase.auth.getSession().then(async ({ data: { session: current } }) => {
      if (!current) {
        setSession(null);
        setAuthReady(true);
        return;
      }

      const { error } = await supabase.auth.getUser();
      if (error) {
        await supabase.auth.signOut();
        setSession(null);
      } else {
        setSession(current);
      }
      setAuthReady(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      // Al llegar desde el enlace de recuperacion, Supabase entrega una sesion
      // temporal. Hay que pedir la contrasena nueva antes de mostrar la app.
      if (event === 'PASSWORD_RECOVERY') setRecoveringPassword(true);
      if (event === 'SIGNED_OUT') {
        setData([]);
        setCategories([]);
        setSavingsGoals([]);
        setBudgets([]);
        setRecurrentes([]);
        setCuentas([]);
        setDeudas([]);
        setListas([]);
        setListaItems([]);
        setCargaInicial(true);
        setAcceso(null);
        setUsuarios([]);
        olvidarAccesos();
        // El snapshot sobrevive al cierre de la app a proposito, pero no al
        // cierre de sesion: son saldos y movimientos en el disco del
        // dispositivo. La cola SI se conserva —son movimientos que el usuario
        // escribio y que no existen en ningun otro lado.
        void borrarSnapshots();
        borrarCopiaListas();
      }
      setSession(nextSession);
      setAuthReady(true);
    });

    return () => subscription.unsubscribe();
  }, []);

  /* ──────────────────────────────── datos ─────────────────────────────── */

  // Se depende del id y no del objeto `session`: Supabase emite una sesion
  // nueva en cada refresco de token (cada hora), y eso recargaria toda la app.
  const userId = session?.user.id ?? null;

  /**
   * `silencioso` distingue "el usuario pidio actualizar" de "la app esta
   * arrancando". El trabajo es el mismo; lo que cambia es que en el primer caso
   * la pantalla no se vacia y al terminar se confirma con un aviso, porque el
   * usuario hizo algo y espera respuesta.
   */
  const aplicarListas = useCallback((resultado: ResultadoListas) => {
    setListas(resultado.listas);
    setListaItems(resultado.items);
    setHayListas(resultado.disponible);
  }, []);

  const loadAppData = useCallback(async (silencioso = false) => {
    if (!userId) return;
    if (silencioso) setRefrescando(true);
    else setLoading(true);

    /**
     * Primero se sube lo que quedo escrito sin senal, DESPUES se lee.
     *
     * Al reves, la lectura del servidor traeria una lista sin esos movimientos
     * y pisaria los locales: al usuario le pareceria que se perdieron justo
     * cuando volvio la conexion.
     */
    let sincronizadas = 0;
    let descartadas = 0;
    if (estaEnLinea()) {
      try {
        const resultado = await sincronizarPendientes();
        sincronizadas = resultado.creadas.length;
        descartadas = resultado.descartadas;
      } catch (err) {
        console.error('Error sincronizando pendientes:', err);
      }
      // Los cambios de listas hechos sin señal. Van despues de los
      // movimientos: el gasto de una compra cerrada sin señal sube primero.
      try {
        await sincronizarListas();
      } catch (err) {
        console.error('Error sincronizando listas:', err);
      }
    }

    try {
      const [
        transactions,
        categoryList,
        goalsList,
        budgetList,
        recurringList,
        accountList,
        debtList,
        listasRes,
      ] = await Promise.all([
        fetchTransactions(),
        fetchCategories(),
        fetchSavingsGoals(),
        fetchBudgets(),
        fetchRecurring(),
        fetchAccounts(),
        fetchDebts(),
        // Una funcion nueva no debe tumbar la carga de toda la app.
        fetchListas().catch((err): ResultadoListas => {
          console.error('Error cargando listas:', err);
          return { disponible: false, listas: [], items: [], desdeCopia: false };
        }),
      ]);

      aplicarListas(listasRes);

      setDeudas(debtList.datos);
      setHayDeudas(debtList.disponible);
      setCategories(categoryList);
      setSavingsGoals(goalsList);
      setBudgets(budgetList.datos);
      setBudgetsDisponibles(budgetList.disponible);
      setRecurrentes(recurringList.datos);
      setRecurrentesDisponibles(recurringList.disponible);
      setCuentas(accountList.datos);
      setHayCuentas(accountList.disponible);

      /**
       * Las cuotas no son una tabla que exista o no, son tres columnas de
       * `transactions`. Lo normal es deducirlo de las filas que ya llegaron,
       * sin pedir nada extra. El sondeo explicito —que cuesta un 400 en la
       * consola— solo hace falta cuando no hay ni un movimiento del cual
       * deducirlo, es decir en una cuenta recien creada.
       */
      const deducido = hayColumnasDeCuotas();
      if (deducido === null) void cuotasDisponibles().then(setHayCuotas);
      else setHayCuotas(deducido);

      // El bucket de recibos no se puede deducir de los datos: hay que
      // preguntarle a Storage. Es una sola llamada por carga.
      void recibosDisponibles().then(setHayRecibos);

      // Los recurrentes que ya tocan este mes se materializan al abrir la app.
      // Se agregan al estado en vez de recargar: la insercion ya devolvio la
      // fila completa.
      let movimientos = transactions;
      if (recurringList.disponible && recurringList.datos.length > 0) {
        try {
          const cuentaPorDefecto = cuentasActivas(accountList.datos)[0]?.id ?? null;
          const generadas = await generarRecurrentesPendientes(
            recurringList.datos,
            cuentaPorDefecto
          );
          if (generadas.length > 0) {
            movimientos = [...generadas, ...movimientos];
            setRecurrentes((await fetchRecurring()).datos);
            toast.info(
              generadas.length === 1
                ? 'Se registró 1 movimiento recurrente de este mes'
                : `Se registraron ${generadas.length} movimientos recurrentes de este mes`
            );
          }
        } catch {
          // Que falle la generacion no debe impedir ver las finanzas.
          toast.error('Revisa los recurrentes antes de confiar en la proyección. Actualiza para reintentar.');
        }
      }

      setData(movimientos);
      setError(null);
      setDesdeCache(false);
      setUltimaActualizacion(new Date());

      // Copia local para poder abrir la app sin señal. Se guarda despues de
      // materializar los recurrentes para que la foto sea la definitiva.
      void guardarSnapshot({
        userId,
        transactions: movimientos,
        accounts: accountList.datos,
        categories: categoryList,
        savingsGoals: goalsList,
        budgets: budgetList.datos,
        recurrentes: recurringList.datos,
        ...(debtList.disponible ? { debts: debtList.datos } : {}),
      });

      if (sincronizadas > 0) {
        toast.success(
          sincronizadas === 1
            ? 'Se sincronizó 1 movimiento que habías registrado sin conexión'
            : `Se sincronizaron ${sincronizadas} movimientos registrados sin conexión`
        );
      }
      if (descartadas > 0) {
        toast.error(
          `${descartadas} movimiento(s) guardados sin conexión fueron rechazados al subirlos y se descartaron`
        );
      }
      // Sin este aviso, actualizar cuando no ha cambiado nada no se distingue de
      // que el boton no haya funcionado.
      if (silencioso && sincronizadas === 0 && descartadas === 0) {
        toast.success('Datos actualizados');
      }
    } catch (err) {
      /**
       * Si no se pudo leer del servidor se muestra la ultima copia local en vez
       * de una pantalla de error. Ver tus numeros de ayer es infinitamente mas
       * util que "No se pudo cargar la información", y el aviso deja claro que
       * pueden estar desactualizados.
       */
      const copia = await leerSnapshot(userId);
      if (copia) {
        setData(copia.transactions);
        setCategories(copia.categories);
        setSavingsGoals(copia.savingsGoals);
        setBudgets(copia.budgets);
        setRecurrentes(copia.recurrentes);
        setCuentas(copia.accounts);
        setHayCuentas(copia.accounts.length > 0);
        if (copia.debts) {
          setDeudas(copia.debts);
          setHayDeudas(true);
        }
        // Las listas tienen su propia copia local: fetchListas recurre a ella
        // cuando no hay red.
        const copiaListas = await fetchListas().catch(() => null);
        if (copiaListas) aplicarListas(copiaListas);
        setDesdeCache(true);
        setError(null);
      } else {
        setError(errorMessage(err, 'No se pudo cargar la información'));
      }
      if (silencioso) toast.error(errorMessage(err, 'No se pudo actualizar'));
    } finally {
      setLoading(false);
      setCargaInicial(false);
      setRefrescando(false);
      setPorSincronizar(await contarPendientesDeSincronizar());
      setCambiosListas(await cambiosListasPendientes());
    }
  }, [toast, userId, aplicarListas]);

  const refrescarDatos = useCallback(() => {
    if (import.meta.env.VITE_LEDGER) return window.location.reload();
    void loadAppData(true);
  }, [loadAppData]);

  /**
   * Se resuelve ANTES de pedir ningun dato. Para una cuenta pendiente la RLS
   * rechaza las ocho tablas, asi que arrancar la carga sin saberlo solo
   * produciria una pantalla de errores de permisos en vez de una explicacion.
   */
  const comprobarAcceso = useCallback(async () => {
    if (!userId) return;
    try {
      setAcceso(await fetchAccess());
    } catch (err) {
      console.error('Error comprobando el acceso:', err);
      // Sin veredicto se asume lo restrictivo, pero con boton de reintentar:
      // dar por bueno el acceso ante un fallo seria dejar la puerta abierta
      // justo cuando algo no funciona.
      setAcceso({ aprobado: false, esAdmin: false });
    }
  }, [userId]);

  useEffect(() => {
    if (!authReady) return;
    if (!userId) {
      setAcceso(null);
      return;
    }
    void comprobarAcceso();
  }, [authReady, userId, comprobarAcceso]);

  const recargarUsuarios = useCallback(async () => {
    if (!acceso?.esAdmin) return;
    setUsuarios(await fetchUsuarios());
  }, [acceso?.esAdmin]);

  useEffect(() => {
    void recargarUsuarios();
  }, [recargarUsuarios]);

  useEffect(() => {
    if (!authReady) return;
    if (!userId || !acceso) {
      setLoading(false);
      return;
    }
    if (!acceso.aprobado) {
      setLoading(false);
      return;
    }
    loadAppData();
  }, [authReady, userId, acceso, loadAppData]);

  /**
   * Al recuperar la señal se sube la cola sola, sin que el usuario tenga que
   * recargar ni enterarse. El evento `online` del navegador miente a veces
   * (dice que hay red cuando solo hay wifi sin internet), pero el peor caso es
   * un intento fallido que deja todo en cola.
   */
  useEffect(() => {
    const alConectar = () => {
      setEnLinea(true);
      // Una cuenta pendiente esta en la pantalla de espera: pedir datos al
      // volver la señal solo produciria rechazos de la RLS.
      if (acceso?.aprobado) loadAppData();
    };
    const alDesconectar = () => setEnLinea(false);

    window.addEventListener('online', alConectar);
    window.addEventListener('offline', alDesconectar);
    return () => {
      window.removeEventListener('online', alConectar);
      window.removeEventListener('offline', alDesconectar);
    };
  }, [acceso?.aprobado, loadAppData]);

  /* ─────────────────────────── periodo y filtros ──────────────────────── */

  const rango = useMemo(
    () => resolvePeriod(filters.period, { dateFrom: filters.dateFrom, dateTo: filters.dateTo }),
    [filters.period, filters.dateFrom, filters.dateTo]
  );

  const filteredData = useMemo(() => applyFilters(data, filters, rango), [data, filters, rango]);

  /**
   * Transacciones del periodo inmediatamente anterior, con los mismos filtros,
   * para poder calcular la variacion. Antes la variacion se sacaba del dataset
   * completo mientras el resto de KPIs usaba los datos filtrados, asi que al
   * filtrar esa tarjeta no se movia.
   */
  const previousData = useMemo(() => {
    const anterior = previousPeriod(rango.desde, rango.hasta);
    if (!anterior) return [];
    return applyFilters(data, filters, anterior);
  }, [data, filters, rango]);

  const kpis = useMemo(
    () => computeKpis(filteredData, previousData, savingsGoals),
    [filteredData, previousData, savingsGoals]
  );

  /* ── Saldos, agenda y disponible: NO dependen del periodo ── */

  /**
   * Estos tres bloques usan `data` completo y `today()`, no el rango filtrado.
   * "Cuanta plata tengo" y "que tengo que pagar" son preguntas sobre el
   * presente; filtrarlas por "mes pasado" no significaria nada.
   */
  const currentMonth = toMonthKey(today());
  const monthTotals = useMemo(
    () => computeKpis(data.filter(tx => toMonthKey(tx.fecha) === currentMonth), [], []),
    [data, currentMonth]
  );
  const saldos = useMemo(() => saldosPorCuenta(cuentas, data), [cuentas, data]);
  const total = useMemo(() => saldoTotal(saldos), [saldos]);
  const sinCuenta = useMemo(() => movimientosSinCuenta(data), [data]);

  const deudasResumen = useMemo(() => resumenDeudas(deudas, data), [deudas, data]);
  // Las deudas con fecha limite entran en la agenda junto a pendientes y
  // recurrentes: "Juan me paga el 15" es un cobro con dia, como cualquier otro.
  const agenda = useMemo(
    () => construirAgenda(data, recurrentes, today(), deudasResumen.estados),
    [data, recurrentes, deudasResumen.estados]
  );


  /**
   * El contador sobre el icono de la app instalada.
   *
   * Es lo mas cerca que se puede estar de una notificacion sin montar
   * infraestructura de push (servidor, claves VAPID, permisos, una Edge
   * Function que despierte al usuario). Donde la API no existe, no pasa nada.
   */
  useEffect(() => {
    actualizarBadge(agenda.urgentes.length);
  }, [agenda.urgentes.length]);

  const disponible = useMemo(
    () => disponibleDelMes(data, recurrentes, total),
    [data, recurrentes, total]
  );

  // Proyeccion y presupuestos siempre miran el mes en curso, no el periodo
  // seleccionado: "voy a cerrar el mes en X" solo tiene sentido para este mes.
  const proyeccion = useMemo(() => proyeccionCierreMes(data), [data]);

  const presupuestos = useMemo(
    () => estadoPresupuestos(data, budgets.map(b => ({ categoria: b.categoria, amount: b.amount }))),
    [data, budgets]
  );

  const categoryNames = useMemo(() => categories.map(category => category.name), [categories]);

  // Las transferencias se descartan: "Transferencia" no es una categoria que
  // uno quiera ver en el filtro junto a Mercado y Arriendo.
  const availableCategorias = useMemo(
    () =>
      Array.from(
        new Set([...categoryNames, ...soloIngresosYGastos(data).map(item => item.categoria)])
      ).sort((a, b) => a.localeCompare(b)),
    [categoryNames, data]
  );

  /* ────────────────────────────── acciones ────────────────────────────── */

  const handleSaveTransaction = async (payload: Omit<Transaction, 'id' | 'user_id'>) => {
    // Actualizacion puntual del array en vez de recargar las tres tablas
    // completas en cada guardado.
    if (modalState?.mode === 'edit') {
      const updated = await updateTransaction(modalState.tx.id, payload);
      setData(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      toast.success('Movimiento actualizado');
    } else {
      const { transaccion, encolada } = await createTransaction(payload);
      setData(prev => [transaccion, ...prev]);

      if (encolada) {
        setPorSincronizar(total => total + 1);
        toast.info('Guardado sin conexión. Se subirá solo cuando vuelva la señal.');
      } else {
        toast.success('Movimiento guardado');
      }
    }
  };

  const ordenarPorFecha = (items: Transaction[]) =>
    [...items].sort((a, b) => b.fecha.getTime() - a.fecha.getTime());

  const SEGUNDOS_PARA_DESHACER = 6000;

  /**
   * Borrar con ventana de arrepentimiento.
   *
   * El movimiento desaparece de la pantalla al instante, pero la llamada al
   * servidor se retrasa unos segundos: si le das a "Deshacer", el borrado
   * simplemente nunca ocurre. Es mas seguro que borrar y recrear —si el
   * "recrear" fallara por falta de señal, el dato se perderia de verdad— y
   * menos molesto que un dialogo de confirmacion en cada borrado acertado.
   *
   * Si cierras la app dentro de esa ventana el movimiento sigue ahi al volver.
   * Es el fallo benigno: no perder nada.
   *
   * Las dos patas de una transferencia se borran juntas; borrar una sola
   * dejaria una cuenta con plata que salio y la otra sin la que entro.
   */
  const handleDeleteTransaction = (tx: Transaction, compraCompleta = false) => {
    const grupo = tx.transfer_group;
    const compra = compraCompleta ? tx.compra_id : null;

    const afectadas = data.filter(item =>
      compra
        ? item.compra_id === compra
        : grupo
          ? item.transfer_group === grupo
          : item.id === tx.id
    );
    if (afectadas.length === 0) return;

    const ids = new Set(afectadas.map(item => item.id));
    setData(prev => prev.filter(item => !ids.has(item.id)));

    const temporizador = window.setTimeout(async () => {
      borradosEnEspera.current.delete(tx.id);
      try {
        if (compra) await deleteCompra(compra);
        else if (grupo) await deleteTransfer(grupo);
        else await deleteTransaction(tx.id);
      } catch (err) {
        setData(prev => ordenarPorFecha([...prev, ...afectadas]));
        toast.error(errorMessage(err, 'No se pudo eliminar la transacción'));
      }
    }, SEGUNDOS_PARA_DESHACER);

    borradosEnEspera.current.set(tx.id, temporizador);

    const mensaje = compra
      ? `Compra de ${afectadas.length} cuotas eliminada`
      : grupo
        ? 'Transferencia eliminada'
        : 'Movimiento eliminado';

    toast.success(mensaje, {
      label: 'Deshacer',
      onClick: () => {
        window.clearTimeout(temporizador);
        borradosEnEspera.current.delete(tx.id);
        setData(prev => ordenarPorFecha([...prev, ...afectadas]));
      },
    });
  };

  /* ────────────────────────────── deudas ──────────────────────────────── */

  const handleCrearDeuda = async (input: NuevaDeudaInput) => {
    const { deuda, movimiento } = await createDebt(input);
    setDeudas(prev => [deuda, ...prev]);
    setData(prev => ordenarPorFecha([movimiento, ...prev]));
    toast.success(
      input.tipo === 'me_deben'
        ? `Préstamo a ${deuda.persona} registrado`
        : `Préstamo de ${deuda.persona} registrado`
    );
  };

  const handleMovimientoDeuda = async (input: MovimientoInput) => {
    const movimiento = await registrarMovimientoDeDeuda({
      deuda: input.estado.deuda,
      operacion: input.operacion,
      importe: input.importe,
      fecha: input.fecha,
      account_id: input.account_id,
    });

    setData(prev => ordenarPorFecha([movimiento, ...prev]));

    if (input.operacion === 'original') {
      const total = Math.max(0, input.estado.pendiente) + input.importe;
      toast.success(`Registrado. Ahora el total es ${formatCurrency(total)}`);
      return;
    }

    const restante = input.estado.pendiente - input.importe;
    toast.success(
      restante > 0
        ? `Registrado. Quedan ${formatCurrency(restante)}`
        : `Deuda con ${input.estado.deuda.persona} saldada`
    );
  };

  /** Persona y nota. El monto no se edita aqui: sale de los movimientos. */
  const handleEditarDeuda = async (
    estado: EstadoDeuda,
    cambios: Pick<Debt, 'persona' | 'descripcion' | 'fecha_limite'>
  ) => {
    const actualizada = await updateDebt(estado.deuda.id, cambios);
    setDeudas(prev => prev.map(item => (item.id === actualizada.id ? actualizada : item)));
    toast.success('Deuda actualizada');
  };

  const handleDesarchivarDeuda = async (estado: EstadoDeuda) => {
    try {
      const actualizada = await updateDebt(estado.deuda.id, { archivada: false });
      setDeudas(prev => prev.map(item => (item.id === actualizada.id ? actualizada : item)));
      toast.success(`Deuda con ${estado.deuda.persona} restaurada`);
    } catch (err) {
      toast.error(errorMessage(err, 'No se pudo desarchivar la deuda'));
    }
  };

  const handleArchivarDeuda = async (estado: EstadoDeuda) => {
    try {
      const actualizada = await updateDebt(estado.deuda.id, { archivada: true });
      setDeudas(prev => prev.map(item => (item.id === actualizada.id ? actualizada : item)));
      toast.success('Deuda archivada', {
        label: 'Deshacer',
        onClick: () => {
          void updateDebt(estado.deuda.id, { archivada: false }).then(vuelta =>
            setDeudas(prev => prev.map(item => (item.id === vuelta.id ? vuelta : item)))
          );
        },
      });
    } catch (err) {
      toast.error(errorMessage(err, 'No se pudo archivar la deuda'));
    }
  };

  /**
   * Borra la ficha, no los movimientos: la plata se movio de verdad y borrar el
   * historial descuadraria los saldos. Al quedarse sin `debt_id` esos
   * movimientos vuelven a contar como gasto o ingreso normal, que es justo lo
   * que son si la deuda se dio por perdida.
   */
  const handleEliminarDeuda = async (estado: EstadoDeuda) => {
    try {
      await deleteDebt(estado.deuda.id);
      setDeudas(prev => prev.filter(item => item.id !== estado.deuda.id));
      setData(prev =>
        prev.map(item => (item.debt_id === estado.deuda.id ? { ...item, debt_id: null } : item))
      );
      toast.success('Deuda eliminada. Sus movimientos se conservan.');
    } catch (err) {
      toast.error(errorMessage(err, 'No se pudo eliminar la deuda'));
    }
  };

  /* ────────────────────────────── listas ──────────────────────────────── */

  const refrescarCambiosListas = () => {
    void cambiosListasPendientes().then(setCambiosListas);
  };

  const handleCrearLista = async (nombre: string, categoria: string) => {
    const { lista } = await crearLista({ nombre, categoria });
    setListas(prev => [lista, ...prev]);
    navigate(`/lista/${lista.id}`);
  };

  /** Una lista nueva con los mismos ítems, sin tachar. */
  const handleRepetirLista = async (origen: ShoppingList) => {
    const copiar = listaItems
      .filter(item => item.list_id === origen.id)
      .sort((a, b) => a.orden - b.orden);
    const { lista, items } = await crearLista({
      nombre: origen.nombre,
      categoria: origen.categoria,
      items: copiar,
    });
    setListas(prev => [lista, ...prev]);
    setListaItems(prev => [...prev, ...items]);
    toast.success('Lista nueva con los mismos ítems');
    navigate(`/lista/${lista.id}`);
  };

  const handleEditarLista = async (
    lista: ShoppingList,
    cambios: Pick<ShoppingList, 'nombre' | 'categoria'>
  ) => {
    const actualizada = await actualizarLista(lista.id, cambios);
    setListas(prev => prev.map(item => (item.id === actualizada.id ? actualizada : item)));
  };

  const handleBorrarLista = async (lista: ShoppingList) => {
    await borrarLista(lista.id);
    setListas(prev => prev.filter(item => item.id !== lista.id));
    setListaItems(prev => prev.filter(item => item.list_id !== lista.id));
    refrescarCambiosListas();
    toast.success('Lista borrada');
    navigate('/lista');
  };

  const handleAgregarItem = async (lista: ShoppingList, datos: NuevoItemInput) => {
    const orden =
      listaItems
        .filter(item => item.list_id === lista.id)
        .reduce((max, item) => Math.max(max, item.orden), -1) + 1;
    const item = await crearItem({ list_id: lista.id, comprado: false, orden, ...datos });
    setListaItems(prev => [...prev, item]);
    refrescarCambiosListas();
  };

  /**
   * Tachar se ve al instante y se guarda despues: en el supermercado, esperar
   * la respuesta del servidor en cada toque haria la lista inusable. Si el
   * servidor lo rechaza, se deshace y se avisa. Sin señal no falla: se encola.
   */
  const handleActualizarItem = (item: ShoppingItem, cambios: CambiosItem) => {
    setListaItems(prev => prev.map(actual => (actual.id === item.id ? { ...actual, ...cambios } : actual)));
    actualizarItem(item.id, cambios)
      .then(refrescarCambiosListas)
      .catch(err => {
        setListaItems(prev => prev.map(actual => (actual.id === item.id ? item : actual)));
        toast.error(errorMessage(err, 'No se pudo guardar el cambio'));
      });
  };

  const handleBorrarItem = (item: ShoppingItem) => {
    setListaItems(prev => prev.filter(actual => actual.id !== item.id));
    borrarItem(item.id)
      .then(refrescarCambiosListas)
      .catch(err => {
        setListaItems(prev => [...prev, item]);
        toast.error(errorMessage(err, 'No se pudo quitar'));
      });
  };

  /**
   * Cerrar la compra: primero el gasto, despues la lista.
   *
   * En ese orden porque el gasto es lo que importa. Si la lista no se pudiera
   * cerrar, el gasto ya quedo registrado y basta con cerrarla otra vez; al
   * reves quedaria una lista "comprada" sin su gasto, que es justo lo que se
   * queria evitar.
   */
  const handleTerminarCompra = async (input: TerminarCompraInput) => {
    const { lista } = input;
    const { transaccion, encolada } = await createTransaction({
      fecha: input.fecha,
      tipo: 'Gasto',
      categoria: lista.categoria,
      importe: input.total,
      estado_pago: 'Pagado',
      descripcion: input.descripcion,
      account_id: input.account_id,
      transfer_group: null,
      compra_id: null,
      cuota_numero: null,
      cuota_total: null,
      debt_id: null,
      recibo_path: null,
    });
    setData(prev => ordenarPorFecha([transaccion, ...prev]));
    if (encolada) setPorSincronizar(total => total + 1);

    try {
      await completarLista(lista.id, input.total, encolada ? null : transaccion.id);
    } catch (err) {
      toast.error(
        errorMessage(err, 'El gasto quedó registrado, pero no se pudo cerrar la lista. Ciérrala de nuevo.')
      );
      return;
    }

    setListas(prev =>
      prev.map(item =>
        item.id === lista.id
          ? {
              ...item,
              estado: 'completada',
              total: input.total,
              completada_en: new Date(),
              transaction_id: encolada ? null : transaccion.id,
            }
          : item
      )
    );

    const mensaje = `Compra registrada: ${formatCurrency(input.total)} en ${lista.categoria}`;

    if (input.pasarPendientes) {
      const faltantes = listaItems.filter(item => item.list_id === lista.id && !item.comprado);
      try {
        const nueva = await crearLista({
          nombre: lista.nombre,
          categoria: lista.categoria,
          items: faltantes,
        });
        setListas(prev => [nueva.lista, ...prev]);
        setListaItems(prev => [...prev, ...nueva.items]);
        toast.success(`${mensaje}. Lo que faltó quedó en una lista nueva.`);
      } catch {
        toast.success(mensaje);
        toast.info('No se pudo crear la lista con lo que faltó. Usa "Repetir lista" cuando tengas señal.');
      }
    } else {
      toast.success(encolada ? `${mensaje}. Se subirá cuando vuelva la señal.` : mensaje);
    }

    refrescarCambiosListas();
    navigate('/lista');
  };

  /* ────────────────────────────── recibos ─────────────────────────────── */

  const handleAdjuntarRecibo = async (tx: Transaction, archivo: File) => {
    const ruta = await subirRecibo(tx.id, archivo);
    const actualizado = await updateTransaction(tx.id, { recibo_path: ruta });
    setData(prev => prev.map(item => (item.id === tx.id ? actualizado : item)));
  };

  const handleQuitarRecibo = async (tx: Transaction) => {
    if (tx.recibo_path) await borrarRecibo(tx.recibo_path);
    const actualizado = await updateTransaction(tx.id, { recibo_path: null });
    setData(prev => prev.map(item => (item.id === tx.id ? actualizado : item)));
  };

  const handleCompra = async (input: CompraInput) => {
    const creadas = await createCompraACuotas({
      total: input.total,
      cuotas: input.cuotas,
      primeraFecha: input.primeraFecha,
      categoria: input.categoria,
      descripcion: input.descripcion,
      account_id: input.account_id,
      primeraPagada: input.primeraPagada,
    });

    setData(prev => ordenarPorFecha([...creadas, ...prev]));
    toast.success(`Compra registrada en ${creadas.length} cuotas`);
  };

  const handleTransfer = async (input: TransferInput) => {
    const creadas = await createTransfer(input);
    setData(prev => [...creadas, ...prev]);
    toast.success('Transferencia registrada');
  };

  /** Un toque desde la agenda, sin abrir el formulario. */
  const handleMarcarPagado = async (id: string) => {
    const snapshot = data;
    const movimiento = data.find(item => item.id === id);
    if (!movimiento) return;

    setData(prev =>
      prev.map(item => (item.id === id ? { ...item, estado_pago: 'Pagado' as const } : item))
    );

    try {
      const actualizado = await updateTransaction(id, { estado_pago: 'Pagado' });
      setData(prev => prev.map(item => (item.id === id ? actualizado : item)));
      toast.success(
        movimiento.tipo === 'Gasto' ? 'Marcado como pagado' : 'Marcado como cobrado'
      );
    } catch (err) {
      setData(snapshot);
      toast.error(errorMessage(err, 'No se pudo actualizar el movimiento'));
    }
  };

  const handleCreateAccount = async (input: {
    nombre: string;
    tipo: AccountType;
    saldoInicial: number;
  }) => {
    const creada = await createAccount(input);
    setCuentas(prev => [...prev, creada].sort((a, b) => a.orden - b.orden));
  };

  const handleUpdateAccount = async (id: string, changes: Partial<Account>) => {
    const actualizada = await updateAccount(id, changes);
    setCuentas(prev => prev.map(item => (item.id === id ? actualizada : item)));
  };

  const handleDeleteAccount = async (id: string, reassignTo?: string) => {
    await deleteAccount(id, reassignTo);
    setCuentas(prev => prev.filter(item => item.id !== id));

    /**
     * Se refrescan solo los movimientos, no `loadAppData()`. Recargarlo todo
     * levanta el `loading` de pantalla completa, y al volver el panel de
     * Configuración se remonta: terminabas de vuelta en el menú de secciones,
     * lejos de donde estabas. Los recurrentes tambien pudieron reasignarse, asi
     * que se traen aparte.
     */
    const [movimientos, recurringList] = await Promise.all([fetchTransactions(), fetchRecurring()]);
    setData(movimientos);
    setRecurrentes(recurringList.datos);
  };

  const handleImport = async (rows: Array<Omit<Transaction, 'id' | 'user_id'>>) => {
    const insertadas = await createTransactionsBulk(rows);
    await loadAppData();
    return insertadas;
  };

  const reloadCategories = async () => {
    const categoryList = await fetchCategories();
    setCategories(categoryList);
    setFilters(prev => ({
      ...prev,
      categorias: prev.categorias.filter(name => categoryList.some(item => item.name === name)),
    }));
  };

  const handleAddCategory = async (name: string) => {
    await createCategory(name);
    await reloadCategories();
  };

  /**
   * Se recarga todo y no solo las categorias: el nombre cambio tambien dentro
   * de los movimientos, los presupuestos y los recurrentes, que es de donde
   * salen los KPIs y las graficas.
   */
  const handleRenameCategory = async (oldName: string, newName: string) => {
    await renameCategory(oldName, newName);
    await Promise.all([reloadCategories(), loadAppData()]);
  };

  const handleDeleteCategory = async (name: string, reassignTo?: string) => {
    await deleteCategory(name, reassignTo);
    await Promise.all([reloadCategories(), loadAppData()]);
  };

  const handleSetAprobado = async (idUsuario: string, aprobado: boolean) => {
    await setAprobado(idUsuario, aprobado);
    await recargarUsuarios();
  };

  const handleAddGoal = async (name: string, amount: number) => {
    const goal = await createSavingsGoal({ name, amount });
    setSavingsGoals(prev => [goal, ...prev]);
  };

  const handleUpdateGoal = async (id: string, name: string, amount: number) => {
    const updated = await updateSavingsGoal(id, { name, amount });
    setSavingsGoals(prev => prev.map(goal => (goal.id === id ? updated : goal)));
  };

  const handleDeleteGoal = async (id: string) => {
    await deleteSavingsGoal(id);
    setSavingsGoals(prev => prev.filter(goal => goal.id !== id));
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setModalState(null);
    navigate('/');
  };

  const handleSaveBudget = async (categoria: string, amount: number) => {
    const guardado = await upsertBudget(categoria, amount);
    setBudgets(prev => {
      const sinEsa = prev.filter(b => b.id !== guardado.id && b.categoria !== guardado.categoria);
      return [...sinEsa, guardado].sort((a, b) => a.categoria.localeCompare(b.categoria));
    });
  };

  const handleDeleteBudget = async (id: string) => {
    await deleteBudget(id);
    setBudgets(prev => prev.filter(b => b.id !== id));
  };

  const handleCreateRecurring = async (
    input: Omit<RecurringTransaction, 'id' | 'ultima_generacion' | 'activo'>
  ) => {
    const creado = await createRecurring(input);
    setRecurrentes(prev => [...prev, creado].sort((a, b) => a.dia_del_mes - b.dia_del_mes));
  };

  const handleToggleRecurring = async (id: string, activo: boolean) => {
    await toggleRecurring(id, activo);
    setRecurrentes(prev => prev.map(item => (item.id === id ? { ...item, activo } : item)));
  };

  const handleDeleteRecurring = async (id: string) => {
    await deleteRecurring(id);
    setRecurrentes(prev => prev.filter(item => item.id !== id));
  };

  const openCreate = () => setModalState({ mode: 'create' });

  /** Respaldo rapido desde el menu de cuenta, sin pasar por Configuración. */
  const handleExport = () => {
    if (data.length === 0) {
      toast.info('Todavía no hay movimientos para exportar');
      return;
    }
    downloadCsv(data, `mis-finanzas-${toDateString(today())}.csv`, cuentas);
    toast.success(`${data.length} movimientos exportados`);
  };

  /* ────────────────────────────── render ──────────────────────────────── */

  if (!authReady) {
    return (
      <div className="loading-container">
        <div className="spinner" />
        <p>Verificando tu sesión...</p>
      </div>
    );
  }

  if (recoveringPassword) {
    return (
      <ResetPassword
        onDone={() => {
          setRecoveringPassword(false);
          toast.success('Contraseña actualizada');
        }}
      />
    );
  }

  if (!session) return <Auth />;

  if (!acceso) {
    return (
      <div className="loading-container">
        <div className="spinner" />
        <p>Comprobando tu acceso...</p>
      </div>
    );
  }

  if (!acceso.aprobado) {
    return <PendingApproval email={session.user.email} onRetry={comprobarAcceso} />;
  }

  if (loading) {
    return (
      <div className="loading-container">
        <div className="spinner" />
        <p>Cargando tus finanzas...</p>
      </div>
    );
  }

  const filtersBar = (
    <FiltersBar
      filters={filters}
      setFilters={setFilters}
      availableCategorias={availableCategorias}
      accounts={cuentas}
      resultCount={filteredData.length}
    />
  );

  // El mismo boton en Inicio y en Transacciones: son las dos vistas que miran
  // datos que pueden haber cambiado desde otro dispositivo.
  const botonActualizar = (
    <RefreshButton
      onClick={refrescarDatos}
      refrescando={refrescando}
      ultimaActualizacion={ultimaActualizacion}
      enLinea={enLinea}
    />
  );

  /**
   * El dashboard va de "ahora" a "historia", en ese orden.
   *
   * Arriba, sin filtro de periodo: cuanta plata tienes, cuanto puedes gastar y
   * que se te viene. Son las tres preguntas que uno se hace al abrir la app y
   * ninguna depende del rango de fechas.
   *
   * Debajo, ya con el selector de periodo: como te fue. Ahi si tiene sentido
   * mirar "mes pasado" o "ultimos 3 meses".
   */
  const dashboard = (
    <>
      <div className="overview-heading"><h2>Resumen del mes</h2>{botonActualizar}</div>
      <div className="overview-balances">
      {hayCuentas && <SaldoHero ingresos={monthTotals.totalIngresos} gastos={monthTotals.totalGastos} saldos={saldos} total={total} sinCuenta={sinCuenta} />}

      <div className="quick-actions">
        <button type="button" onClick={openCreate} className="primary-action"><Plus size={18}/>Nuevo movimiento</button>
        <Link to="/plan"><ChartNoAxesCombined size={19}/>Plan financiero</Link>
      </div>
      <MesEnCurso disponible={disponible} proyeccion={proyeccion} />

      </div>
      <AgendaPanel
        agenda={agenda}
        onMarcarPagado={handleMarcarPagado}
        onAbonarDeuda={debtId => {
          const estado = deudasResumen.estados.find(item => item.deuda.id === debtId);
          if (estado) setDeudaModal({ modo: 'movimiento', estado, operacion: 'abono' });
        }}
      />

      {hayDeudas && <DeudasResumen resumen={deudasResumen} />}

      <BudgetsPanel estados={presupuestos} />

      <div className="dashboard-divider">
        <span>Cómo te fue</span>
      </div>

      <PeriodSelector
        value={filters.period}
        onChange={period => setFilters(prev => ({ ...prev, period }))}
        rango={rango}
      />

      {filtersBar}

      <div className={`balance-hero ${kpis.beneficioNeto >= 0 ? 'is-positive' : 'is-negative'}`}>
        <span className="balance-hero__label">Balance del periodo</span>
        <strong className="balance-hero__value">{formatCurrency(kpis.beneficioNeto)}</strong>
        <div className="balance-hero__meta">
          <span>{kpis.beneficioNeto >= 0 ? 'Estás ahorrando' : 'Estás gastando de más'}</span>
          {kpis.tieneComparativo && (
            <span className="balance-hero__delta">
              {formatPercent(kpis.variacionAhorro)} vs periodo anterior
            </span>
          )}
        </div>
      </div>

      {/* Antes eran ocho tarjetas mas un desplegable con otras cuatro. Se
          quedaron las dos que se miran: numero de movimientos, ticket medio y
          mayor gasto individual no cambiaban ninguna decision, y "mayor
          categoria" ya sale mejor en la grafica de barras de abajo. */}
      <div className="kpi-grid">
        <KpiCard
          title="Ingresos"
          value={formatCurrency(kpis.totalIngresos)}
          icon={TrendingUp}
          color="var(--success)"
          subtitle={
            kpis.ingresosPendientes > 0
              ? `+${formatCurrency(kpis.ingresosPendientes)} por cobrar`
              : undefined
          }
        />
        <KpiCard
          title="Gastos"
          value={formatCurrency(kpis.totalGastos)}
          icon={TrendingDown}
          color="var(--danger)"
          subtitle={
            kpis.gastosPendientes > 0
              ? `+${formatCurrency(kpis.gastosPendientes)} por pagar`
              : undefined
          }
        />
      </div>

      <GoalsPanel metas={kpis.metas} />

      <Suspense
        fallback={
          <div className="card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
            Cargando gráficas...
          </div>
        }
      >
        <DashboardCharts data={filteredData} allData={data} />
      </Suspense>
    </>
  );

  return (
    <div className="dashboard-container">
      <header className="app-header">
        <div className="app-header__brand">
          <h1 className="app-title"><img aria-hidden="true" src="/dyango-finance.svg" alt="" width="26" height="26"/> DyangoFinance</h1>
          {import.meta.env.MODE==='sites'&&<p className="sandbox-note">{import.meta.env.VITE_LEDGER?'Libro privado · Sites':'Prueba · Datos ficticios'}</p>}
        </div>

        <div className="app-header__actions">
          {/* El boton grande solo en escritorio: en celular esta accion vive en
              el FAB de la barra inferior, dentro del alcance del pulgar. */}
          <button onClick={openCreate} className="primary-action hide-mobile">
            <Plus size={18} />
            Nuevo movimiento
          </button>

          <AccountMenu conLista={hayListas} conDeudas={hayDeudas}
            email={session.user.email ?? ''}
            onLogout={handleLogout}
            onExport={handleExport}
          />
        </div>
      </header>

      <TopNav onAdd={openCreate} conDeudas={hayDeudas} conLista={hayListas} />

      <SyncBanner
        enLinea={enLinea}
        porSincronizar={porSincronizar}
        desdeCache={desdeCache}
        onReintentar={refrescarDatos}
      />

      {error && (
        <div className="error-banner">
          <AlertCircle size={18} />
          <span>{error}</span>
          <button onClick={() => loadAppData()} className="error-banner__action">
            Reintentar
          </button>
        </div>
      )}


      <Routes>
        <Route path="/plan" element={<Plan key={session.user.id} transactions={data} accounts={cuentas} debts={deudas} recurring={recurrentes} categories={categoryNames} goals={savingsGoals} onImport={handleImport} />} />
        <Route path="/" element={dashboard} />
        <Route
          path="/transacciones"
          element={
            <>
              {botonActualizar}
              <PeriodSelector
                value={filters.period}
                onChange={period => setFilters(prev => ({ ...prev, period }))}
                rango={rango}
              />
              {filtersBar}
              <TransactionsTable
                transactions={filteredData}
                accounts={cuentas}
                hayRecibos={hayRecibos}
                enLinea={enLinea}
                onEdit={tx => setModalState({ mode: 'edit', tx })}
                onRepeat={tx => setModalState({ mode: 'repeat', tx })}
                onDelete={handleDeleteTransaction}
                onAdjuntarRecibo={handleAdjuntarRecibo}
                onQuitarRecibo={handleQuitarRecibo}
              />
            </>
          }
        />
        <Route
          path="/lista"
          element={
            hayListas ? (
              <>
                {botonActualizar}
                <ListasPanel
                  listas={listas}
                  items={listaItems}
                  categorias={categoryNames}
                  cambiosSinSubir={cambiosListas}
                  onCrear={handleCrearLista}
                  onRepetir={handleRepetirLista}
                />
              </>
            ) : cargaInicial ? null : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/lista/:id"
          element={
            hayListas || cargaInicial ? (
              <ListaDetalle
                listas={listas}
                items={listaItems}
                categorias={categoryNames}
                accounts={cuentas}
                presupuestos={presupuestos}
                cargando={cargaInicial}
                onAgregar={handleAgregarItem}
                onActualizarItem={handleActualizarItem}
                onBorrarItem={handleBorrarItem}
                onEditarLista={handleEditarLista}
                onBorrarLista={handleBorrarLista}
                onRepetir={handleRepetirLista}
                onTerminar={handleTerminarCompra}
              />
            ) : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/deudas"
          element={
            hayDeudas ? (
              <>
                {botonActualizar}
                <DeudasPanel
                  resumen={deudasResumen}
                  accounts={cuentas}
                  onNueva={() => setDeudaModal({ modo: 'nueva' })}
                  onAbonar={estado => setDeudaModal({ modo: 'movimiento', estado, operacion: 'abono' })}
                  onPrestarMas={estado =>
                    setDeudaModal({ modo: 'movimiento', estado, operacion: 'original' })
                  }
                  onEditar={handleEditarDeuda}
                  onArchivar={handleArchivarDeuda}
                  onDesarchivar={handleDesarchivarDeuda}
                  onEliminar={handleEliminarDeuda}
                />
              </>
            ) : cargaInicial ? null : (
              // Sin la migracion 005 no hay deudas que mostrar. Se espera a
              // que termine la carga: al recargar estando en /deudas,
              // `hayDeudas` todavia es false y mandaria al Inicio sin motivo.
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/configuracion"
          element={
            <SettingsPanel
              email={session.user.email ?? ''}
              categories={categories}
              loading={loading}
              transactions={data}
              savingsGoals={savingsGoals}
              budgets={budgets}
              budgetsDisponibles={budgetsDisponibles}
              recurrentes={recurrentes}
              recurrentesDisponibles={recurrentesDisponibles}
              saldos={saldos}
              cuentas={cuentas}
              cuentasDisponibles={hayCuentas}
              onCreateAccount={handleCreateAccount}
              onUpdateAccount={handleUpdateAccount}
              onDeleteAccount={handleDeleteAccount}
              onAddCategory={handleAddCategory}
              onRenameCategory={handleRenameCategory}
              onDeleteCategory={handleDeleteCategory}
              esAdmin={acceso.esAdmin}
              miUserId={session.user.id}
              usuarios={usuarios}
              onSetAprobado={handleSetAprobado}
              onReloadUsuarios={recargarUsuarios}
              onAddGoal={handleAddGoal}
              onUpdateGoal={handleUpdateGoal}
              onDeleteGoal={handleDeleteGoal}
              onSaveBudget={handleSaveBudget}
              onDeleteBudget={handleDeleteBudget}
              onCreateRecurring={handleCreateRecurring}
              onToggleRecurring={handleToggleRecurring}
              onDeleteRecurring={handleDeleteRecurring}
              onImport={handleImport}
            />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {modalState !== null && (
        <TransactionModal
          categories={categoryNames}
          accounts={cuentas}
          transactions={data}
          hayCuotas={hayCuotas}
          onClose={() => setModalState(null)}
          onSave={handleSaveTransaction}
          onTransfer={handleTransfer}
          onCompra={handleCompra}
          editingTransaction={modalState.mode === 'edit' ? modalState.tx : undefined}
          prefill={modalState.mode === 'repeat' ? modalState.tx : undefined}
        />
      )}

      {deudaModal !== null && (
        <DeudaModal
          accounts={cuentas}
          sobre={
            deudaModal.modo === 'movimiento'
              ? { estado: deudaModal.estado, operacion: deudaModal.operacion }
              : undefined
          }
          onClose={() => setDeudaModal(null)}
          onCrear={handleCrearDeuda}
          onMovimiento={handleMovimientoDeuda}
        />
      )}

      <footer className="app-footer">
        {import.meta.env.MODE==='sites' && <p>{import.meta.env.VITE_LEDGER?'Copia independiente de Supabase. Los cambios se guardan en Sites.':'Demo sin conexión a tu cuenta. Al recargar se reinician los datos.'}</p>}
        © {new Date().getFullYear()} DyangoFinance · DyangoTech
      </footer>
    </div>
  );
};

export default App;
