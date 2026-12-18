# تشغيل البوت على خادم Oracle المجاني

البوت يحتاج خادماً يعمل دائماً وقرصاً يحفظ الربط بالرقم. هذا الدليل يشغّله على خادم **Oracle Cloud Always Free**: العنوان العام والبيانات فيه مجانيان. يتولى السكربت `setup.sh` كل شيء: Docker، والجدار الناري، وHTTPS بشهادة تتجدد وحدها، والبوت.

> **تنبيه:** قد توقف Oracle الخوادم المجانية التي تبقى خاملة 7 أيام (المعالج أقل من 20%). والبوت خفيف فقد يبدو خاملاً. تجنّب ذلك بترقية الحساب إلى **Pay As You Go**: تبقى الموارد المجانية بلا رسوم، ولا تدفع إلا ما يتجاوز حدودها.

## 1. الحساب والخادم (مرة واحدة)

1. أنشئ حساباً في `cloud.oracle.com` (Free Tier). تُطلب بطاقة للتحقق فقط. اختر **Home Region** قريبة، ويفضّل **Germany Central (Frankfurt)** حيث الموقع وقاعدة البيانات. المنطقة لا تتغير بعد الإنشاء.
2. **Compute ← Instances ← Create instance**:
   - **Image:** Canonical Ubuntu 24.04.
   - **Shape:** `VM.Standard.E2.1.Micro` (عليها شارة Always Free)، أو `VM.Standard.A1.Flex` بمعالج واحد و6 GB.
   - **Networking:** شبكة جديدة (VCN) بشبكة فرعية عامة، مع **Assign a public IPv4 address**.
   - **SSH keys:** اضغط **Save private key** واحفظ الملف.
3. افتح المنفذين للإنترنت: من صفحة الخادم ← **Subnet** ← **Security Lists** ← القائمة الافتراضية ← **Add Ingress Rules**، وأضف قاعدتين:
   - Source CIDR `0.0.0.0/0`، والبروتوكول TCP، و**Destination Port** `80`.
   - المثل للمنفذ `443`.

## 2. الدخول إلى الخادم

من الحاسوب: `ssh -i <ملف-المفتاح> ubuntu@<العنوان-العام>`.

من الهاتف: تطبيق SSH (مثل Termius). أضف المفتاح المحفوظ، والمستخدم `ubuntu`، والعنوان العام من صفحة الخادم.

## 3. جلب كود البوت

المستودع خاص، فيُعطى الخادم مفتاح قراءة فقط:

```bash
ssh-keygen -t ed25519 -N "" -f ~/.ssh/almalab -C almalab-bot
cat ~/.ssh/almalab.pub
```

انسخ السطر الظاهر، وفي GitHub افتح: المستودع ← **Settings ← Deploy keys ← Add deploy key**. الصقه **دون** تفعيل Allow write access.

ثم على الخادم:

```bash
GIT_SSH_COMMAND="ssh -i ~/.ssh/almalab -o StrictHostKeyChecking=accept-new" \
  git clone --depth 1 --filter=blob:none --sparse git@github.com:taha162/football.git
cd football
git sparse-checkout set whatsapp-bot
git config core.sshCommand "ssh -i ~/.ssh/almalab"
```

## 4. التشغيل

```bash
sudo bash whatsapp-bot/deploy/setup.sh
```

يطلب السكربت **WHATSAPP_BOT_SECRET**. انسخه من Vercel ← المشروع ← Settings ← Environment Variables، والصقه هناك (لا يظهر أثناء اللصق). لا تلصقه في أي محادثة.

في النهاية يطبع عنوان البوت، مثل `https://203-0-113-7.sslip.io`.

## 5. ربطه بالموقع

1. في Vercel اجعل **WHATSAPP_BOT_URL** هو العنوان الذي طبعه السكربت، ثم **Deployments ← آخر نشر ← Redeploy**.
2. في الموقع: **الإدارة ← الإعدادات ← بوت واتساب**. يظهر رمز QR، فامسحه من هاتف رقم «الملعب»: **واتساب ← الأجهزة المرتبطة ← ربط جهاز**.
3. جرّب: اطلب رمزاً من الموقع وأرسله من واتساب.

## بعد ذلك

- **تحديث البوت:** `cd ~/football && git pull && sudo bash whatsapp-bot/deploy/setup.sh`. يبقى الربط بالرقم والإعدادات.
- **السجلات:** `sudo docker compose -f ~/football/whatsapp-bot/deploy/compose.yaml logs -f bot`
- **نسخة احتياطية من الربط** (سرية مثل كلمة المرور):
  `sudo docker run --rm -v almalab-bot_bot-data:/data -v ~:/backup alpine tar czf /backup/bot-data.tgz -C /data .`
- **إن تغيّر عنوان الخادم العام:** شغّل `setup.sh` مرة أخرى، وضع العنوان الجديد في Vercel.

الإعدادات والسر في `whatsapp-bot/deploy/.env` على الخادم فقط، ولا يقرؤها إلا root، ولا تُرفع إلى المستودع.
