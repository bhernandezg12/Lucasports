# LUCASPORTS — Activación de la gestión de ventas
La rama incorpora productos editables, inventario por talla, pedidos, comprobantes PDF, registro manual de ventas y checkout local. No requiere nuevas dependencias ni crear otro proyecto Firebase.

## Antes de publicar
1. En el proyecto Firebase que ya usa la tienda, abre Authentication > Sign-in method. Habilita Email/Password y Anonymous.
2. En Authentication > Users crea el usuario con el correo privado elegido para administración con una contraseña nueva y fuerte. No la envíes por chat ni la guardes en GitHub. Copia su UID.
3. En Firestore Data crea la colección `administradores`, un documento cuyo ID sea exactamente ese UID (un campo opcional `activo: true` es suficiente). La existencia del documento permite el acceso. No crees este documento para compradores.
4. Prueba contra un entorno aislado de Firebase o en una ventana de mantenimiento. Reemplaza las reglas publicadas de Firestore y Storage por los archivos de esta rama, manteniendo una copia de las anteriores. Autoriza la conexión de Storage a Firestore si la consola lo pide. Importante: **no publiques el checkout nuevo si las reglas de protección todavía no se han aplicado**. Coordina la publicación de reglas y la web; la tienda anterior no puede escribir con las nuevas reglas.
5. Inicia sesión en /admin con el usuario nuevo. En Facturas > Configurar emisor y llave de pago, completa nombre legal, identificación, dirección, celular, correo y llave Nu. No se incluyen datos personales en el repositorio público; los datos del emisor se almacenan de manera privada hasta que forman parte de un comprobante. La llave se muestra públicamente en el checkout, como parte de las instrucciones de pago.
6. Ve a Inventario y registra las cantidades reales por talla de los productos existentes (no se inventan existencias ni se importan datos sin conciliarlos). Los productos antiguos sin stock configurado siguen visibles pero deben consultarse por WhatsApp; no se pueden cerrar automáticamente. Producto nuevo comienza en cero.
7. Verifica el flujo con un pedido de prueba, usa un entorno de pruebas para no modificar inventario real. No se conecta una pasarela bancaria: solo se verifica la transferencia manualmente. Los pedidos pendientes no reservan existencias. Antes de transferir, el cliente debe confirmar disponibilidad.
8. Revisar: acceso del administrador, bloqueo de accesos de terceros, edición (texto, precio, categoría, tallas, fotos), carga de stock, checkout Manizales (5000 COP), Villamaría (8000 COP), transferencia (15% solo productos), WhatsApp para otras ciudades, pedido manual, confirmación única, PDF descargable desde el panel y desde el mismo navegador del comprador.
9. Solo después de validar en entorno aislado, aprobar y fusionar la rama. Si Vercel está vinculado a main, desplegar desde ahí. No es necesario cambiar las variables Firebase existentes.

## Funcionamiento
- Un cliente registra un pedido pendiente usando Firebase Anonymous Auth. El acceso al comprobante queda restringido a esa cuenta anónima (mismo navegador y sesión), y a los administradores.
- Las reglas limitan la creación pública a solicitudes pendientes; las confirmaciones, inventario y configuración son exclusivos del administrador. No se confía en el precio o stock enviado por un navegador: al confirmar se leen los productos y se valida el precio vigente y las cantidades.
- La transacción de confirmación guarda un consecutivo LS-000001, descuenta inventario y guarda el comprobante en el mismo documento. Si dos operadores confirman el mismo pedido, solo una confirmación tiene efecto. No se modifica el inventario al cancelar un pedido pendiente.
- La URL /pedido/{id} permite seguimiento y descarga del mismo comprobante guardado en Firestore. El PDF se construye en el navegador con el logo original. El documento comercial no es una factura electrónica validada por DIAN.
- El pedido por WhatsApp no modifica inventario; registra esa venta en Pedidos > Registrar venta presencial o por WhatsApp y confírmala.
- Las compras contraentrega pueden confirmarse con pago pendiente; las transferencias deben verificarse antes de confirmar.
- Recomendación operativa: habilitar App Check y revisar límites/alertas de uso de Firebase para prevenir abuso del endpoint de pedidos anónimos. La identificación de los clientes se conserva en la sesión anónima; si borran datos del navegador, recuperarán su PDF contactando a la tienda.

## Pruebas locales
```sh
node --test tests/sales.test.mjs
npm run build
```
