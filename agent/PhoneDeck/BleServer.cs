// © 2026 김용현
using System.Collections.Concurrent;
using PhoneDeck.Core;
using Windows.Devices.Bluetooth;
using Windows.Devices.Bluetooth.GenericAttributeProfile;
using Windows.Security.Cryptography;

namespace PhoneDeck;

/// 안드로이드 크롬(Web Bluetooth)이 붙는 GATT 서버.
/// rx(쓰기)로 조각을 받고 tx(알림)로 조각을 보낸다. 메시지 처리는 Core의 BleLink가 한다.
public sealed class BleServer : IDisposable
{
    public static readonly Guid ServiceUuid = Guid.Parse("6a1f0001-7c2b-4d8e-9a51-70686f6e6564");
    public static readonly Guid RxUuid = Guid.Parse("6a1f0002-7c2b-4d8e-9a51-70686f6e6564");
    public static readonly Guid TxUuid = Guid.Parse("6a1f0003-7c2b-4d8e-9a51-70686f6e6564");

    readonly Settings settings;
    readonly Engine engine;
    readonly Func<long> now;
    readonly ConcurrentDictionary<string, Phone> phones = new();
    GattServiceProvider? provider;
    GattLocalCharacteristic? tx;
    bool disposed;

    /// off, unsupported, advertising, connected:N
    public string State { get; private set; } = "off";
    public event Action? StateChanged;

    sealed class Phone(string id, GattSession session)
    {
        public readonly string Id = id;
        public readonly GattSession Session = session;
        public readonly BleAssembler Assembler = new();
        public readonly SemaphoreSlim SendLock = new(1, 1);
        public BleLink? Link;
    }

    public BleServer(Settings settings, Engine engine, Func<long> now)
    {
        this.settings = settings;
        this.engine = engine;
        this.now = now;
        engine.ToDirect += Broadcast;
    }

    public async Task StartAsync()
    {
        try
        {
            var adapter = await BluetoothAdapter.GetDefaultAsync();
            if (adapter == null || !adapter.IsLowEnergySupported || !adapter.IsPeripheralRoleSupported) { SetState("unsupported"); return; }
            var made = await GattServiceProvider.CreateAsync(ServiceUuid);
            if (made.Error != BluetoothError.Success) { SetState(made.Error == BluetoothError.RadioNotAvailable ? "off" : "unsupported"); return; }
            provider = made.ServiceProvider;

            var rxMade = await provider.Service.CreateCharacteristicAsync(RxUuid, new GattLocalCharacteristicParameters
            {
                CharacteristicProperties = GattCharacteristicProperties.Write | GattCharacteristicProperties.WriteWithoutResponse,
                WriteProtectionLevel = GattProtectionLevel.Plain,
                UserDescription = "rx",
            });
            var txMade = await provider.Service.CreateCharacteristicAsync(TxUuid, new GattLocalCharacteristicParameters
            {
                CharacteristicProperties = GattCharacteristicProperties.Notify,
                ReadProtectionLevel = GattProtectionLevel.Plain,
                UserDescription = "tx",
            });
            if (rxMade.Error != BluetoothError.Success || txMade.Error != BluetoothError.Success) { SetState("unsupported"); return; }
            rxMade.Characteristic.WriteRequested += OnWrite;
            tx = txMade.Characteristic;
            tx.SubscribedClientsChanged += (_, _) => UpdateState();

            provider.AdvertisementStatusChanged += (_, _) => UpdateState();
            provider.StartAdvertising(new GattServiceProviderAdvertisingParameters { IsDiscoverable = true, IsConnectable = true });
            UpdateState();
        }
        catch (Exception)
        {
            SetState("unsupported");
        }
    }

    async void OnWrite(GattLocalCharacteristic sender, GattWriteRequestedEventArgs args)
    {
        var deferral = args.GetDeferral();
        try
        {
            var req = await args.GetRequestAsync();
            if (req == null) return;
            CryptographicBuffer.CopyToByteArray(req.Value, out var bytes);
            if (req.Option == GattWriteOption.WriteWithResponse) req.Respond();
            var phone = PhoneOf(args.Session);
            var text = phone.Assembler.Push(bytes ?? []);
            if (text == null) return;
            await phone.Link!.OnMessageAsync(text);
            if (phone.Link.Closed) Drop(phone.Id);
        }
        catch (Exception) { /* 폰 하나의 오류는 무시 */ }
        finally { deferral.Complete(); }
    }

    Phone PhoneOf(GattSession session)
    {
        var id = session.DeviceId.Id;
        if (phones.TryGetValue(id, out var p)) return p;
        p = new Phone(id, session);
        p.Link = new BleLink(settings, engine, now, m => SendAsync(p, m));
        if (phones.TryAdd(id, p))
        {
            session.SessionStatusChanged += (s, e) => { if (e.Status == GattSessionStatus.Closed) Drop(id); };
            UpdateState();
            return p;
        }
        return phones[id];
    }

    void Drop(string id)
    {
        if (phones.TryRemove(id, out _)) UpdateState();
    }

    async Task SendAsync(Phone p, string text)
    {
        if (tx == null) return;
        await p.SendLock.WaitAsync();
        try
        {
            // 폰이 알림을 구독하기 전이면 잠깐 기다린다
            GattSubscribedClient? client = null;
            for (var i = 0; i < 20 && client == null; i++)
            {
                client = tx.SubscribedClients.FirstOrDefault(c => c.Session.DeviceId.Id == p.Id);
                if (client == null) await Task.Delay(100);
            }
            if (client == null) return;
            var size = Math.Max(20, (int)client.MaxNotificationSize);
            foreach (var chunk in BleFrame.Split(text, size))
                await tx.NotifyValueAsync(CryptographicBuffer.CreateFromByteArray(chunk), client);
        }
        catch (Exception) { }
        finally { p.SendLock.Release(); }
    }

    void Broadcast(string text)
    {
        foreach (var p in phones.Values)
            if (p.Link is { Authed: true, Closed: false }) _ = SendAsync(p, text);
    }

    void UpdateState()
    {
        if (provider == null || disposed) return;
        var n = phones.Values.Count(p => p.Link is { Authed: true, Closed: false });
        if (n == 0) n = phones.Count;
        SetState(n > 0 ? $"connected:{n}"
            : provider.AdvertisementStatus is GattServiceProviderAdvertisementStatus.Started or GattServiceProviderAdvertisementStatus.StartedWithoutAllAdvertisementData
                ? "advertising" : "off");
    }

    void SetState(string s)
    {
        if (State == s) return;
        State = s;
        StateChanged?.Invoke();
    }

    public void Dispose()
    {
        disposed = true;
        engine.ToDirect -= Broadcast;
        try { provider?.StopAdvertising(); } catch { }
        foreach (var p in phones.Values) try { p.Session.Dispose(); } catch { }
        phones.Clear();
    }
}
