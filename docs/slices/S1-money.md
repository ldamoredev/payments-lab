# S1 — Money

## El problema en una frase

Un monto de dinero tiene que atravesar HTTP, memoria, Postgres y Kafka sin cambiar de
valor, y el tipo `number` de JavaScript no puede garantizar eso ni para `0.1 + 0.2`.

## Cómo lo resolví (5 líneas máximo)

Cuatro clases: `Money` (bigint de unidades menores + `Currency`, congelado, constructor
privado), `Currency` (sabe su exponente, instancias interned), `Rate` (racional exacto) y
`RoundingMode` (strategy con template method). La moneda está **en el tipo**:
`usd.add(ars)` no compila, porque el receptor ya fijó el parámetro de tipo.
El exponente ISO 4217 sale de una tabla: USD 2, JPY 0, KWD 3; nada asume "dos decimales".
Un `Rate` es `295/10000`, nunca el float `0.0295`, así que la única operación que puede
introducir una fracción es `multiply` con `Rate`, y ahí redondea half-even. `allocate` no
redondea: trunca y reparte el resto de a una unidad, así que las partes suman exacto.

## Las alternativas que descarté y por qué

- **`number` de centavos.** Correcto para un pago suelto, roto para el trial balance:
  `MAX_SAFE_INTEGER` son ~9·10¹⁵ centavos y la suma de todos los postings del ledger
  llega ahí. Falla en silencio, que es lo peor. (ADR 0001)
- **`NUMERIC(19,4)` + librería decimal.** Exacto, pero más lento en el camino caliente,
  agrega una dependencia, y deja abierto el problema de la escala: cuatro decimales para
  JPY son cuatro dígitos que no pueden existir. Con enteros el estado imposible no es
  representable. Además es lo que ya usan las APIs de pagos, así que evito conversiones
  en el borde.
- **Un tipo "decimal sin redondear" que redondea recién al persistir.** Es la respuesta
  clásica a "redondeá al final", pero mete en el dominio un valor que no puede ser un
  posting. En doble entrada un monto que no es una unidad menor entera no existe. En vez
  de eso compongo los `Rate` (exacto) y redondeo una sola vez. (ADR 0002)
- **`half-up` como default.** Es lo que espera un humano, pero sesga: todos los empates
  se van del cero y el error se acumula en una dirección. Queda disponible por llamada.
- **Módulo de funciones sueltas, estilo `dinero.js` v2** (así lo escribí primero).
  Tree-shakeable y componible, pero eso no vale nada en un package de servidor, y rompe
  el paradigma del resto del repo. Además costaba seguridad de tipos: con funciones,
  `add(a, b)` infiere la moneda de *los dos* argumentos y la ensancha a `'USD' | 'ARS'`,
  así que hay que poner `NoInfer<>` en cada segundo parámetro para que falle en
  compilación. Con métodos, el receptor ya fijó el tipo y no queda nada que inferir. La
  versión OO necesita *menos* trucos para ser segura. (ADR 0003)
- **Redondeo como union de strings + `switch`.** Más simple de leer, pero cada modo nuevo
  edita un `switch` del que dependen los call sites. Como strategy, agregar un modo es
  una subclase que no toca código existente.

## El modo de falla que me sorprendió

El que encontró el property test, no yo: `compareTo` es antisimétrico, pero escribir la
propiedad como `expect(a.compareTo(b)).toBe(-b.compareTo(a))` falla **solo** cuando los
montos son iguales, porque `-0` y `0` son distintos para `Object.is`. Veinte tests de
ejemplo no lo encuentran; `fast-check` lo encontró en la décima corrida. El bug estaba
en el test, no en la implementación, y esa es exactamente la razón de tener properties:
el caso raro aparece solo si algo lo genera.

El segundo: en `allocate`, un destinatario cuya parte exacta ya era entera **igual puede
recibir una unidad de resto**, porque el resto se reparte por posición y no por quién
truncó más. Lo descubrí porque la property "cada parte está a menos de una unidad de su
parte exacta" fallaba con `<`; la cota correcta es `<=`.

## Cómo lo explico en 90 segundos

Tres capas. **Representación:** un value object `Money`, inmutable y con constructor
privado, con un entero en unidad menor (`bigint`) y una `Currency` que sabe su propio
exponente — ISO 4217, porque JPY no tiene decimales y KWD tiene tres. La moneda va en el
parámetro de tipo, así que `usd.add(ars)` ni compila.
**Aritmética:** suma y resta son exactas y no pueden redondear; lo único que puede
introducir una fracción es multiplicar por una tasa, y una tasa es un racional exacto,
no un float. Redondeo half-even por defecto para que los empates se cancelen en vez de
acumularse; si hay una cadena de fees, compongo las tasas primero y redondeo una sola
vez. **Reparto:** `allocate` trunca hacia cero y reparte el resto de a una unidad, con
lo cual la suma de las partes es exactamente el total, para cualquier monto y cualquier
vector de ratios — eso es una property test, no un caso de ejemplo. Esa invariante es la
que necesita el ledger: si un reparto pierde un centavo, la transacción no suma cero.

## La pregunta que me haría un entrevistador hostil

**"¿Por qué `BIGINT` de centavos y no `NUMERIC(19,4)`?"**
Aritmética entera exacta y rápida, y es la representación que ya usan las APIs de pagos,
así que no convierto en el borde. `NUMERIC` es preciso pero más lento en el camino
caliente y me deja el problema de la escala por moneda. Lo que sí pierdo: `bigint` no es
serializable a JSON, así que la frontera HTTP tiene que ser explícita — y prefiero pagar
eso a que un float se escape en un body.

**La que sigue, que es la que duele:** *"Aplicás dos fees seguidos. ¿Redondeás dos
veces?"* Sí, si los aplico uno por uno — y nada en el tipo me lo impide. Por eso existe
`Rate#times`: compongo los racionales, que es exacto, y redondeo una sola vez. Tengo el
caso concreto en un test: sobre USD 11.30, un fee de 2.95% seguido de un corte de 1.5%
da 0 paso a paso y 1 componiendo, porque el 0.335 que se descarta en el primer paso es
justo lo que cruza la mitad. Es una convención, no una garantía del compilador, y está
anotada como el borde más filoso del paquete en el ADR 0002.
