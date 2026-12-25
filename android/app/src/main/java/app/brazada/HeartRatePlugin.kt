package app.brazada

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.UUID

/**
 * Pulso en vivo de una banda o un reloj con el perfil Bluetooth estándar.
 * Eventos: `device` {id, name}, `state` {state} e `hr` {bpm}. Todo el estado vive en el hilo principal.
 * Solo Android 12+: antes, buscar por Bluetooth exigía el permiso de ubicación.
 */
@SuppressLint("MissingPermission") // Cada entrada pública comprueba `granted()`.
@CapacitorPlugin(
    name = "HeartRate",
    permissions = [Permission(alias = "ble", strings = [Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT])],
)
class HeartRatePlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private val found = HashMap<String, BluetoothDevice>()
    private var scan: ScanCallback? = null
    private var gatt: BluetoothGatt? = null
    /** Sensor que la persona quiere usar; null si no hay ninguno. */
    private var wanted: String? = null
    private val stopScan = Runnable { endScan() }
    private val giveUp = Runnable { if (wanted != null && gatt == null) { endScan(); wanted = null; state("missing") } }
    private var pendingRetry: Runnable? = null

    private val adapter: BluetoothAdapter?
        get() = context.getSystemService(BluetoothManager::class.java)?.adapter
    private fun supported() = Build.VERSION.SDK_INT >= 31 && context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)
    private fun granted() = supported() && getPermissionState("ble") == PermissionState.GRANTED
    private fun state(s: String) = notifyListeners("state", JSObject().put("state", s))
    private fun status() = JSObject().put("supported", supported()).put("granted", granted())
        .put("enabled", granted() && adapter?.isEnabled == true)

    @PluginMethod
    fun status(call: PluginCall) = call.resolve(status())

    /** Pide el permiso si falta. La web decide después qué hacer con el estado. */
    @PluginMethod
    fun prepare(call: PluginCall) {
        if (!supported() || granted()) call.resolve(status()) else requestPermissionForAlias("ble", call, "onPermission")
    }

    @PermissionCallback
    private fun onPermission(call: PluginCall) = call.resolve(status())

    @PluginMethod
    fun scan(call: PluginCall) = onMain(call) {
        found.clear()
        startScan(null)
    }

    @PluginMethod
    fun connect(call: PluginCall) {
        val id = call.getString("id")
        if (id.isNullOrEmpty()) return call.reject("id")
        onMain(call) {
            close()
            wanted = id
            state("connecting")
            main.postDelayed(giveUp, FIND_MS)
            // Con la dirección sola no se sabe de qué tipo es: hay que verlo anunciarse antes de conectar.
            found[id]?.let { open(it, false) } ?: startScan(id)
        }
    }

    @PluginMethod
    fun disconnect(call: PluginCall) {
        main.post { close(); call.resolve() }
    }

    override fun handleOnDestroy() = close()

    private fun onMain(call: PluginCall, run: () -> Unit) {
        main.post {
            if (!granted() || adapter?.isEnabled != true) {
                call.reject("bluetooth")
                return@post
            }
            try {
                run()
                call.resolve()
            } catch (e: Exception) {
                close()
                call.reject("bluetooth", e)
            }
        }
    }

    private fun startScan(target: String?) {
        endScan()
        val scanner = adapter?.bluetoothLeScanner ?: throw IllegalStateException("scanner")
        val cb = object : ScanCallback() {
            override fun onScanResult(type: Int, result: ScanResult) {
                main.post { if (scan === this) seen(result, target) }
            }
            override fun onScanFailed(code: Int) {
                main.post { if (scan === this) { endScan(); state("missing") } }
            }
        }
        scan = cb
        scanner.startScan(
            listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(SERVICE)).build()),
            ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(),
            cb,
        )
        main.postDelayed(stopScan, FIND_MS)
    }

    private fun seen(result: ScanResult, target: String?) {
        val device = result.device
        val isNew = found.put(device.address, device) == null
        if (target != null) {
            if (device.address == target && wanted == target && gatt == null) { endScan(); open(device, false) }
            return
        }
        if (isNew) notifyListeners("device", JSObject().put("id", device.address).put("name", result.scanRecord?.deviceName ?: device.name ?: ""))
    }

    private fun endScan() {
        main.removeCallbacks(stopScan)
        val cb = scan ?: return
        scan = null
        try { adapter?.bluetoothLeScanner?.stopScan(cb) } catch (_: Exception) { /* Bluetooth apagado o permiso retirado */ }
    }

    /** `auto`: espera a que el sensor vuelva a estar cerca, sin límite de tiempo. */
    private fun open(device: BluetoothDevice, auto: Boolean) {
        main.removeCallbacks(giveUp)
        endScan()
        gatt = device.connectGatt(context, auto, callback, BluetoothDevice.TRANSPORT_LE)
    }

    private fun close() {
        wanted = null
        main.removeCallbacks(giveUp)
        pendingRetry?.let { main.removeCallbacks(it); pendingRetry = null }
        endScan()
        val g = gatt
        gatt = null
        try { g?.disconnect(); g?.close() } catch (_: Exception) { /* permiso retirado */ }
    }

    private fun lost(g: BluetoothGatt) {
        if (gatt !== g) return
        val device = g.device
        gatt = null
        try { g.close() } catch (_: Exception) { /* permiso retirado */ }
        val id = wanted ?: return
        state("connecting")
        pendingRetry?.let { main.removeCallbacks(it) }
        val retry = Runnable {
            pendingRetry = null
            if (wanted == id && gatt == null) {
                try { open(device, true) } catch (_: Exception) { close(); state("missing") }
            }
        }
        pendingRetry = retry
        main.postDelayed(retry, RETRY_MS)
    }

    // Llega en hilos de Bluetooth: todo pasa al principal, y lo de una conexión ya cerrada se ignora.
    private val callback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            main.post {
                if (gatt !== g) return@post
                if (newState == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) {
                    if (!g.discoverServices()) lost(g)
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) lost(g)
            }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            main.post {
                if (gatt !== g) return@post
                if (status != BluetoothGatt.GATT_SUCCESS) {
                    lost(g)
                    return@post
                }
                val c = g.getService(SERVICE)?.getCharacteristic(MEASUREMENT)
                val d = c?.getDescriptor(CONFIG)
                if (c == null || d == null) {
                    // Conectó, pero no transmite el pulso (p. ej. un reloj con la transmisión apagada).
                    close()
                    state("missing")
                    return@post
                }
                g.setCharacteristicNotification(c, true)
                val on = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
                val ok = if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(d, on) == BluetoothStatusCodes.SUCCESS else legacyWrite(g, d, on)
                if (!ok) lost(g)
            }
        }

        override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
            main.post {
                if (gatt !== g) return@post
                if (status == BluetoothGatt.GATT_SUCCESS) state("connected") else lost(g)
            }
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) = measure(g, value)

        @Deprecated("Android 12")
        @Suppress("DEPRECATION")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT < 33) measure(g, c.value ?: return)
        }
    }

    @Suppress("DEPRECATION")
    private fun legacyWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, value: ByteArray): Boolean {
        d.value = value
        return g.writeDescriptor(d)
    }

    private fun measure(g: BluetoothGatt, value: ByteArray) {
        val bpm = HrPacket.bpm(value) ?: return
        main.post { if (gatt === g) notifyListeners("hr", JSObject().put("bpm", bpm)) }
    }

    companion object {
        private const val FIND_MS = 20_000L
        private const val RETRY_MS = 1_000L
        private val SERVICE: UUID = UUID.fromString("0000180d-0000-1000-8000-00805f9b34fb")
        private val MEASUREMENT: UUID = UUID.fromString("00002a37-0000-1000-8000-00805f9b34fb")
        private val CONFIG: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    }
}
