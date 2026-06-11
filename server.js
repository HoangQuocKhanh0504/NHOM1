const express = require('express');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const app = express();
const PORT = process.env.PORT || 3000;

// ==================== CORS MIDDLEWARE ====================
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') {
        return res.sendStatus(200);
    }
    next();
});

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.use('/sanpham', express.static('sanpham'));
app.use('/avatars', express.static('avatars'));

// Cấu hình multer để upload avatar
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const avatarsDir = path.join(__dirname, 'avatars');
        if (!fs.existsSync(avatarsDir)) {
            fs.mkdirSync(avatarsDir, { recursive: true });
        }
        cb(null, avatarsDir);
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '_' + Math.round(Math.random() * 1E9);
        const ext = path.extname(file.originalname);
        cb(null, req.body.username + '_' + uniqueSuffix + ext);
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const allowedTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Chỉ chấp nhận file ảnh!'), false);
        }
    }
});

// Danh sách file cần thiết
const FILES = {
    TK: path.join(__dirname, 'data', 'tk.json'),
    STAFF: path.join(__dirname, 'data', 'staff.json'),
    PRODUCTS: path.join(__dirname, 'data', 'products.json'),
    OTP: path.join(__dirname, 'data', 'otp.json'),
    CHAT: path.join(__dirname, 'data', 'chats.json'),
    ORDERS: path.join(__dirname, 'data', 'orders.json'),
    LOGIN_LOG: path.join(__dirname, 'logs', 'login_logs.json'),
    REGISTER_LOG: path.join(__dirname, 'logs', 'register_logs.json'),
    OTP_LOG: path.join(__dirname, 'logs', 'otp_logs.json')
};

// Cấu hình MB Bank
const SEPAY_CONFIG = {
    ACCOUNT_NUMBER: '39649715092010',
    ACCOUNT_NAME: 'HOANG QUOC KHANH',
    BANK_NAME: 'MB',
    BANK_CODE: 'MB',
    API_KEY: 'ZWZYE3RATXZP75BKB7PMUICD2F1VJ6AUJRUULQ5MKCQSCM4KLYCEBLXJGHPAVRN8'
};

// Lưu các kết nối SSE
const clients = {};

// Tạo thư mục
const createDirectories = () => {
    const dirs = ['logs', 'data', 'public', 'sanpham', 'avatars'];
    dirs.forEach(dir => {
        const dirPath = path.join(__dirname, dir);
        if (!fs.existsSync(dirPath)) {
            fs.mkdirSync(dirPath, { recursive: true });
            console.log(`📁 Đã tạo thư mục: ${dir}`);
        }
    });
};

// Đọc file JSON an toàn
const readJSON = (filePath, defaultValue = []) => {
    try {
        if (!fs.existsSync(filePath)) {
            writeJSON(filePath, defaultValue);
            return defaultValue;
        }
        const data = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(data);
    } catch (error) {
        console.error(`Lỗi đọc file ${filePath}:`, error);
        return defaultValue;
    }
};

// Ghi file JSON an toàn
const writeJSON = (filePath, data) => {
    try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2));
        return true;
    } catch (error) {
        console.error(`Lỗi ghi file ${filePath}:`, error);
        return false;
    }
};

// Xóa OTP cũ
const cleanExpiredOTP = () => {
    const otps = readJSON(FILES.OTP);
    const now = Date.now();
    const validOtps = otps.filter(otp => otp.expiresAt > now);
    if (otps.length !== validOtps.length) {
        writeJSON(FILES.OTP, validOtps);
        console.log(`🧹 Đã xóa ${otps.length - validOtps.length} OTP hết hạn`);
    }
};

// Gửi thông báo SSE đến client
function sendPaymentNotification(orderId, status, transaction) {
    const client = clients[orderId];
    if (client) {
        client.write(`data: ${JSON.stringify({ orderId, status, transaction, timestamp: new Date().toISOString() })}\n\n`);
        console.log(`📤 Đã gửi thông báo SSE cho đơn hàng ${orderId}: ${status}`);
    } else {
        console.log(`⚠️ Không tìm thấy client SSE cho đơn hàng ${orderId}`);
    }
}

// Khởi tạo dữ liệu mặc định
const initializeDefaultData = async () => {
    createDirectories();
    
    if (!fs.existsSync(FILES.PRODUCTS)) {
        writeJSON(FILES.PRODUCTS, []);
        console.log('📦 Đã tạo file products.json (rỗng)');
    }
    
    if (!fs.existsSync(FILES.ORDERS)) writeJSON(FILES.ORDERS, []);
    
    let staffs = readJSON(FILES.STAFF);
    if (staffs.length === 0) {
        const hashedPassword = await bcrypt.hash('nhanvien123', 10);
        staffs.push({
            id: Date.now(),
            username: 'nhanvien',
            fullname: 'Nhân Viên Support',
            email: 'support@fjcomputer.com',
            password: hashedPassword,
            role: 'staff',
            avatar: null,
            createdAt: new Date().toISOString()
        });
        writeJSON(FILES.STAFF, staffs);
        console.log('✅ Đã tạo tài khoản nhân viên mặc định: nhanvien / nhanvien123');
    }
    
    let users = readJSON(FILES.TK);
    const adminExists = users.find(u => u.username === 'admin');
    if (!adminExists) {
        const hashedPassword = await bcrypt.hash('admin123', 10);
        users.push({
            id: Date.now(),
            username: 'admin',
            email: 'admin@fjcomputer.com',
            fullname: 'Administrator',
            phone: '',
            password: hashedPassword,
            role: 'admin',
            cart: [],
            orders: [],
            favorites: [],
            loyaltyPoints: 0,
            avatar: null,
            emailVerified: true,
            createdAt: new Date().toISOString()
        });
        writeJSON(FILES.TK, users);
        console.log('✅ Đã tạo tài khoản admin mặc định: admin / admin123');
    }
    
    const userExists = users.find(u => u.username === 'user1');
    if (!userExists) {
        const hashedPassword = await bcrypt.hash('user123', 10);
        users.push({
            id: Date.now(),
            username: 'user1',
            email: 'user1@example.com',
            fullname: 'Nguyễn Văn A',
            phone: '0909123456',
            password: hashedPassword,
            role: 'user',
            cart: [],
            orders: [],
            favorites: [],
            loyaltyPoints: 0,
            avatar: null,
            createdAt: new Date().toISOString()
        });
        writeJSON(FILES.TK, users);
        console.log('✅ Đã tạo tài khoản user mặc định: user1 / user123');
    }
    
    if (!fs.existsSync(FILES.CHAT)) writeJSON(FILES.CHAT, []);
    if (!fs.existsSync(FILES.OTP)) writeJSON(FILES.OTP, []);
    if (!fs.existsSync(FILES.LOGIN_LOG)) writeJSON(FILES.LOGIN_LOG, []);
    if (!fs.existsSync(FILES.REGISTER_LOG)) writeJSON(FILES.REGISTER_LOG, []);
    if (!fs.existsSync(FILES.OTP_LOG)) writeJSON(FILES.OTP_LOG, []);
};

// ==================== API SSE ====================

app.get('/api/payment/sse/:orderId', (req, res) => {
    const { orderId } = req.params;
    
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*'
    });
    
    clients[orderId] = res;
    console.log(`🔌 Client SSE kết nối cho đơn hàng: ${orderId}`);
    
    const pingInterval = setInterval(() => {
        if (clients[orderId]) {
            res.write(`: ping\n\n`);
        } else {
            clearInterval(pingInterval);
        }
    }, 30000);
    
    req.on('close', () => {
        clearInterval(pingInterval);
        delete clients[orderId];
        console.log(`🔌 Client SSE ngắt kết nối cho đơn hàng: ${orderId}`);
    });
});

// ==================== API NHÂN VIÊN ====================

app.post('/api/staff/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        console.log(`👔 Nhân viên đăng nhập: ${username}`);
        
        const staffs = readJSON(FILES.STAFF);
        const staff = staffs.find(s => s.username === username);
        
        if (!staff) {
            return res.status(401).json({ success: false, message: 'Sai tên đăng nhập hoặc mật khẩu!' });
        }
        
        const isValid = await bcrypt.compare(password, staff.password);
        
        if (!isValid) {
            return res.status(401).json({ success: false, message: 'Sai tên đăng nhập hoặc mật khẩu!' });
        }
        
        const { password: _, ...staffInfo } = staff;
        console.log(`✅ Nhân viên đăng nhập thành công: ${staff.username}`);
        res.json({ success: true, message: 'Đăng nhập thành công!', staff: staffInfo });
        
    } catch (error) {
        console.error('Lỗi đăng nhập nhân viên:', error);
        res.status(500).json({ success: false, message: 'Lỗi server!' });
    }
});

app.get('/api/staff/customers', (req, res) => {
    const users = readJSON(FILES.TK);
    const safeUsers = users.map(({ password, ...rest }) => rest);
    res.json({ success: true, customers: safeUsers });
});

app.get('/api/staff/customer/:username', (req, res) => {
    const users = readJSON(FILES.TK);
    const user = users.find(u => u.username === req.params.username);
    if (!user) return res.status(404).json({ success: false });
    const { password, ...userInfo } = user;
    res.json({ success: true, customer: userInfo });
});

app.get('/api/staff/orders/:username', (req, res) => {
    const users = readJSON(FILES.TK);
    const user = users.find(u => u.username === req.params.username);
    if (!user) return res.status(404).json({ success: false });
    res.json({ success: true, orders: user.orders || [] });
});

app.put('/api/staff/order/status', (req, res) => {
    try {
        const { orderId, status, username } = req.body;
        const users = readJSON(FILES.TK);
        const userIndex = users.findIndex(u => u.username === username);
        if (userIndex === -1) return res.status(404).json({ success: false });
        const orderIndex = users[userIndex].orders.findIndex(o => o.id == orderId);
        if (orderIndex === -1) return res.status(404).json({ success: false });
        users[userIndex].orders[orderIndex].status = status;
        users[userIndex].orders[orderIndex].updatedAt = new Date().toISOString();
        writeJSON(FILES.TK, users);
        console.log(`✅ Đã cập nhật đơn hàng ${orderId} thành ${status}`);
        res.json({ success: true, message: 'Cập nhật thành công!' });
    } catch (error) {
        console.error('Lỗi cập nhật đơn hàng:', error);
        res.status(500).json({ success: false });
    }
});

// ==================== API CHAT ====================

app.get('/api/chat/messages/:username', (req, res) => {
    const { username } = req.params;
    const chats = readJSON(FILES.CHAT);
    const userMessages = chats.filter(c => c.username === username || c.to === username);
    res.json({ success: true, messages: userMessages });
});

app.get('/api/chat/all', (req, res) => {
    const chats = readJSON(FILES.CHAT);
    res.json({ success: true, messages: chats });
});

app.get('/api/chat/unread', (req, res) => {
    const chats = readJSON(FILES.CHAT);
    const unread = chats.filter(c => !c.isRead && c.to === 'staff');
    res.json({ success: true, unread: unread });
});

app.post('/api/chat/send', (req, res) => {
    try {
        const { username, senderName, message, to } = req.body;
        if (!username || !message) return res.status(400).json({ success: false, message: 'Thiếu thông tin!' });
        const chats = readJSON(FILES.CHAT);
        const newMessage = {
            id: Date.now(),
            username,
            senderName: senderName || username,
            message,
            to: to || 'staff',
            isRead: false,
            timestamp: new Date().toISOString()
        };
        chats.push(newMessage);
        writeJSON(FILES.CHAT, chats);
        console.log(`💬 Tin nhắn từ ${username} đến ${to}: ${message.substring(0, 50)}`);
        res.json({ success: true, message: 'Đã gửi tin nhắn!', chat: newMessage });
    } catch (error) {
        console.error('Lỗi gửi tin nhắn:', error);
        res.status(500).json({ success: false, message: 'Lỗi server!' });
    }
});

app.post('/api/chat/read/:id', (req, res) => {
    try {
        const { id } = req.params;
        const chats = readJSON(FILES.CHAT);
        const index = chats.findIndex(c => c.id == id);
        if (index !== -1) {
            chats[index].isRead = true;
            writeJSON(FILES.CHAT, chats);
            res.json({ success: true });
        } else {
            res.status(404).json({ success: false });
        }
    } catch (error) {
        console.error('Lỗi đánh dấu đã đọc:', error);
        res.status(500).json({ success: false });
    }
});

app.delete('/api/chat/clear/:username', (req, res) => {
    try {
        const { username } = req.params;
        let chats = readJSON(FILES.CHAT);
        chats = chats.filter(c => c.username !== username);
        writeJSON(FILES.CHAT, chats);
        console.log(`🗑️ Đã xóa lịch sử chat của ${username}`);
        res.json({ success: true, message: 'Đã xóa lịch sử chat!' });
    } catch (error) {
        console.error('Lỗi xóa chat:', error);
        res.status(500).json({ success: false });
    }
});

// ==================== API AVATAR ====================

app.post('/api/upload-avatar', upload.single('avatar'), (req, res) => {
    try {
        const { username, type = 'user' } = req.body;
        const avatarFile = req.file;
        if (!avatarFile) return res.status(400).json({ success: false, message: 'Không có file được upload!' });
        const avatarPath = `/avatars/${avatarFile.filename}`;
        if (type === 'staff') {
            const staffs = readJSON(FILES.STAFF);
            const index = staffs.findIndex(s => s.username === username);
            if (index !== -1) {
                if (staffs[index].avatar) {
                    const oldPath = path.join(__dirname, staffs[index].avatar);
                    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
                }
                staffs[index].avatar = avatarPath;
                writeJSON(FILES.STAFF, staffs);
            }
        } else {
            const users = readJSON(FILES.TK);
            const index = users.findIndex(u => u.username === username);
            if (index !== -1) {
                if (users[index].avatar) {
                    const oldPath = path.join(__dirname, users[index].avatar);
                    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
                }
                users[index].avatar = avatarPath;
                writeJSON(FILES.TK, users);
            }
        }
        console.log(`✅ Đã upload avatar cho ${username}`);
        res.json({ success: true, message: 'Upload avatar thành công!', avatar: avatarPath });
    } catch (error) {
        console.error('Lỗi upload avatar:', error);
        res.status(500).json({ success: false, message: 'Lỗi server!' });
    }
});

app.delete('/api/delete-avatar/:username', (req, res) => {
    try {
        const { username } = req.params;
        const { type = 'user' } = req.query;
        if (type === 'staff') {
            const staffs = readJSON(FILES.STAFF);
            const index = staffs.findIndex(s => s.username === username);
            if (index !== -1 && staffs[index].avatar) {
                const avatarPath = path.join(__dirname, staffs[index].avatar);
                if (fs.existsSync(avatarPath)) fs.unlinkSync(avatarPath);
                staffs[index].avatar = null;
                writeJSON(FILES.STAFF, staffs);
            }
        } else {
            const users = readJSON(FILES.TK);
            const index = users.findIndex(u => u.username === username);
            if (index !== -1 && users[index].avatar) {
                const avatarPath = path.join(__dirname, users[index].avatar);
                if (fs.existsSync(avatarPath)) fs.unlinkSync(avatarPath);
                users[index].avatar = null;
                writeJSON(FILES.TK, users);
            }
        }
        console.log(`✅ Đã xóa avatar cho ${username}`);
        res.json({ success: true, message: 'Đã reset avatar!' });
    } catch (error) {
        console.error('Lỗi xóa avatar:', error);
        res.status(500).json({ success: false });
    }
});

app.post('/api/generate-avatar', (req, res) => {
    try {
        const { username, color, letter, type = 'user' } = req.body;
        const filename = `${username}_avatar_${Date.now()}.png`;
        const filepath = path.join(__dirname, 'avatars', filename);
        const avatarPath = `/avatars/${filename}`;
        try {
            const { createCanvas } = require('canvas');
            const canvas = createCanvas(200, 200);
            const ctx = canvas.getContext('2d');
            ctx.beginPath();
            ctx.arc(100, 100, 100, 0, 2 * Math.PI);
            ctx.fillStyle = color;
            ctx.fill();
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 80px "Space Grotesk", Arial';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(letter, 100, 100);
            const buffer = canvas.toBuffer('image/png');
            fs.writeFileSync(filepath, buffer);
        } catch (canvasError) {
            console.warn('Canvas không khả dụng');
            fs.writeFileSync(filepath, '');
        }
        if (type === 'staff') {
            const staffs = readJSON(FILES.STAFF);
            const index = staffs.findIndex(s => s.username === username);
            if (index !== -1) {
                if (staffs[index].avatar) {
                    const oldPath = path.join(__dirname, staffs[index].avatar);
                    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
                }
                staffs[index].avatar = avatarPath;
                writeJSON(FILES.STAFF, staffs);
            }
        } else {
            const users = readJSON(FILES.TK);
            const index = users.findIndex(u => u.username === username);
            if (index !== -1) {
                if (users[index].avatar) {
                    const oldPath = path.join(__dirname, users[index].avatar);
                    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
                }
                users[index].avatar = avatarPath;
                writeJSON(FILES.TK, users);
            }
        }
        console.log(`✅ Đã tạo avatar cho ${username}`);
        res.json({ success: true, message: 'Tạo avatar thành công!', avatar: avatarPath });
    } catch (error) {
        console.error('Lỗi tạo avatar:', error);
        res.status(500).json({ success: false });
    }
});

// ==================== API OTP ====================

app.post('/api/create-otp', (req, res) => {
    try {
        const { email, username, type = 'register' } = req.body;
        if (!email || !username) return res.status(400).json({ success: false, message: 'Thiếu thông tin!' });
        if (type === 'register') {
            const users = readJSON(FILES.TK);
            if (users.find(u => u.email === email)) return res.status(400).json({ success: false, message: 'Email đã được đăng ký!' });
            if (users.find(u => u.username === username)) return res.status(400).json({ success: false, message: 'Tên đăng nhập đã tồn tại!' });
        }
        const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = Date.now() + 5 * 60 * 1000;
        let otps = readJSON(FILES.OTP);
        otps = otps.filter(o => o.email !== email);
        otps.push({ email, username, otp: otpCode, type, expiresAt, createdAt: Date.now() });
        writeJSON(FILES.OTP, otps);
        res.json({ success: true, message: 'OTP đã được tạo!', otp: otpCode, expiresIn: 300 });
    } catch (error) {
        console.error('Lỗi tạo OTP:', error);
        res.status(500).json({ success: false });
    }
});

app.post('/api/verify-otp', (req, res) => {
    try {
        const { email, otp } = req.body;
        const otps = readJSON(FILES.OTP);
        const otpRecord = otps.find(o => o.email === email && o.otp === otp);
        if (!otpRecord) return res.status(400).json({ success: false, message: 'Mã OTP không đúng!' });
        if (Date.now() > otpRecord.expiresAt) {
            const validOtps = otps.filter(o => !(o.email === email && o.otp === otp));
            writeJSON(FILES.OTP, validOtps);
            return res.status(400).json({ success: false, message: 'Mã OTP đã hết hạn!' });
        }
        const validOtps = otps.filter(o => !(o.email === email && o.otp === otp));
        writeJSON(FILES.OTP, validOtps);
        res.json({ success: true, message: 'Xác thực OTP thành công!' });
    } catch (error) {
        console.error('Lỗi xác thực OTP:', error);
        res.status(500).json({ success: false });
    }
});

app.post('/api/resend-otp', (req, res) => {
    try {
        const { email, username, type = 'register' } = req.body;
        const otpCode = Math.floor(100000 + Math.random() * 900000).toString();
        const expiresAt = Date.now() + 5 * 60 * 1000;
        let otps = readJSON(FILES.OTP);
        const existingIndex = otps.findIndex(o => o.email === email);
        if (existingIndex !== -1) {
            otps[existingIndex] = { ...otps[existingIndex], otp: otpCode, expiresAt, createdAt: Date.now() };
        } else {
            otps.push({ email, username, otp: otpCode, type, expiresAt, createdAt: Date.now() });
        }
        writeJSON(FILES.OTP, otps);
        res.json({ success: true, message: 'Đã tạo mã OTP mới!', otp: otpCode, expiresIn: 300 });
    } catch (error) {
        console.error('Lỗi resend OTP:', error);
        res.status(500).json({ success: false });
    }
});

// ==================== API ĐĂNG KÝ & ĐĂNG NHẬP ====================

app.post('/api/register-with-otp', async (req, res) => {
    try {
        const { username, email, password, fullname, phone, otp } = req.body;
        if (!username || !email || !password || !otp) return res.status(400).json({ success: false, message: 'Vui lòng điền đầy đủ thông tin!' });
        if (password.length < 6) return res.status(400).json({ success: false, message: 'Mật khẩu phải có ít nhất 6 ký tự!' });
        const otps = readJSON(FILES.OTP);
        const otpRecord = otps.find(o => o.email === email && o.otp === otp);
        if (!otpRecord) return res.status(400).json({ success: false, message: 'Mã OTP không đúng!' });
        if (Date.now() > otpRecord.expiresAt) return res.status(400).json({ success: false, message: 'Mã OTP đã hết hạn!' });
        const users = readJSON(FILES.TK);
        if (users.find(u => u.username === username)) return res.status(400).json({ success: false, message: 'Tên đăng nhập đã tồn tại!' });
        if (users.find(u => u.email === email)) return res.status(400).json({ success: false, message: 'Email đã được đăng ký!' });
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = {
            id: Date.now(),
            username,
            email,
            fullname: fullname || username,
            phone: phone || '',
            password: hashedPassword,
            role: 'user',
            cart: [],
            orders: [],
            favorites: [],
            loyaltyPoints: 0,
            avatar: null,
            emailVerified: true,
            createdAt: new Date().toISOString()
        };
        users.push(newUser);
        writeJSON(FILES.TK, users);
        const validOtps = otps.filter(o => !(o.email === email && o.otp === otp));
        writeJSON(FILES.OTP, validOtps);
        const registerLogs = readJSON(FILES.REGISTER_LOG);
        registerLogs.unshift({
            id: Date.now(),
            username,
            email,
            ip: req.ip || req.headers['x-forwarded-for'] || 'unknown',
            timestamp: new Date().toISOString()
        });
        writeJSON(FILES.REGISTER_LOG, registerLogs.slice(0, 1000));
        res.json({ success: true, message: 'Đăng ký thành công!' });
    } catch (error) {
        console.error('Lỗi đăng ký:', error);
        res.status(500).json({ success: false });
    }
});

app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const users = readJSON(FILES.TK);
        const user = users.find(u => u.username === username || u.email === username);
        if (!user) return res.status(401).json({ success: false, message: 'Sai tên đăng nhập hoặc mật khẩu!' });
        const isValid = await bcrypt.compare(password, user.password);
        if (!isValid) return res.status(401).json({ success: false, message: 'Sai tên đăng nhập hoặc mật khẩu!' });
        const { password: _, ...userInfo } = user;
        console.log(`✅ Đăng nhập thành công: ${user.username} (role: ${user.role || 'user'})`);
        res.json({ success: true, message: 'Đăng nhập thành công!', user: userInfo, role: user.role || 'user' });
    } catch (error) {
        console.error('Lỗi đăng nhập:', error);
        res.status(500).json({ success: false });
    }
});

app.get('/api/user/:username', (req, res) => {
    const users = readJSON(FILES.TK);
    const user = users.find(u => u.username === req.params.username);
    if (!user) return res.status(404).json({ success: false });
    const { password, ...userInfo } = user;
    res.json({ success: true, user: userInfo });
});

app.put('/api/user/:username', (req, res) => {
    try {
        const { username } = req.params;
        const { fullname, email, phone } = req.body;
        const users = readJSON(FILES.TK);
        const index = users.findIndex(u => u.username === username);
        if (index === -1) return res.status(404).json({ success: false });
        if (email && email !== users[index].email) {
            if (users.find(u => u.email === email && u.username !== username)) return res.status(400).json({ success: false, message: 'Email đã được sử dụng!' });
            users[index].email = email;
        }
        if (fullname) users[index].fullname = fullname;
        if (phone) users[index].phone = phone;
        writeJSON(FILES.TK, users);
        const { password, ...userInfo } = users[index];
        res.json({ success: true, message: 'Cập nhật thành công!', user: userInfo });
    } catch (error) {
        console.error('Lỗi cập nhật user:', error);
        res.status(500).json({ success: false });
    }
});

app.post('/api/change-password', async (req, res) => {
    try {
        const { username, oldPassword, newPassword, isReset } = req.body;
        const users = readJSON(FILES.TK);
        const userIndex = users.findIndex(u => u.username === username);
        if (userIndex === -1) return res.status(404).json({ success: false });
        if (!isReset) {
            const isValid = await bcrypt.compare(oldPassword, users[userIndex].password);
            if (!isValid) return res.status(401).json({ success: false, message: 'Mật khẩu cũ không đúng!' });
        }
        if (newPassword.length < 6) return res.status(400).json({ success: false, message: 'Mật khẩu mới phải có ít nhất 6 ký tự!' });
        users[userIndex].password = await bcrypt.hash(newPassword, 10);
        writeJSON(FILES.TK, users);
        res.json({ success: true, message: 'Đổi mật khẩu thành công!' });
    } catch (error) {
        console.error('Lỗi đổi mật khẩu:', error);
        res.status(500).json({ success: false });
    }
});

// ==================== API SẢN PHẨM ====================

app.get('/api/products', (req, res) => {
    const products = readJSON(FILES.PRODUCTS);
    res.json(products);
});

app.get('/api/products/:id', (req, res) => {
    const products = readJSON(FILES.PRODUCTS);
    const product = products.find(p => p.id == req.params.id);
    if (!product) return res.status(404).json({ success: false });
    res.json(product);
});

// ==================== API GIỎ HÀNG ====================

app.post('/api/cart/update', (req, res) => {
    try {
        const { username, cart } = req.body;
        const users = readJSON(FILES.TK);
        const index = users.findIndex(u => u.username === username);
        if (index !== -1) {
            users[index].cart = cart;
            writeJSON(FILES.TK, users);
            res.json({ success: true });
        } else {
            res.status(404).json({ success: false });
        }
    } catch (error) {
        console.error('Lỗi cập nhật giỏ hàng:', error);
        res.status(500).json({ success: false });
    }
});

app.get('/api/cart/:username', (req, res) => {
    const users = readJSON(FILES.TK);
    const user = users.find(u => u.username === req.params.username);
    if (!user) return res.status(404).json({ success: false });
    res.json({ success: true, cart: user.cart || [] });
});

// ==================== API ĐƠN HÀNG ====================

app.post('/api/checkout', (req, res) => {
    try {
        const { username, order } = req.body;
        console.log(`📦 Nhận yêu cầu tạo đơn hàng từ user: ${username}`);
        console.log(`   Order ID: ${order.id}, Total: ${order.total}`);
        
        const users = readJSON(FILES.TK);
        const index = users.findIndex(u => u.username === username);
        if (index === -1) {
            console.log(`❌ Không tìm thấy user: ${username}`);
            return res.status(404).json({ success: false, message: 'Không tìm thấy user!' });
        }
        
        const newOrder = { 
            id: order.id, 
            ...order, 
            status: 'pending', 
            paymentStatus: 'pending', 
            createdAt: new Date().toISOString() 
        };
        
        if (!users[index].orders) users[index].orders = [];
        users[index].orders.unshift(newOrder);
        users[index].cart = [];
        const points = Math.floor(order.total * 0.01);
        users[index].loyaltyPoints = (users[index].loyaltyPoints || 0) + points;
        writeJSON(FILES.TK, users);
        
        const orders = readJSON(FILES.ORDERS);
        orders.unshift(newOrder);
        writeJSON(FILES.ORDERS, orders);
        
        console.log(`✅ Đã tạo đơn hàng thành công: ${order.id} cho user ${username}`);
        res.json({ success: true, orderId: order.id, points: points });
        
    } catch (error) {
        console.error('❌ Lỗi thanh toán:', error);
        res.status(500).json({ success: false, message: 'Lỗi server!' });
    }
});

app.get('/api/orders/:username', (req, res) => {
    const users = readJSON(FILES.TK);
    const user = users.find(u => u.username === req.params.username);
    if (!user) return res.status(404).json({ success: false });
    res.json({ success: true, orders: user.orders || [] });
});

// ==================== API YÊU THÍCH ====================

app.post('/api/favorites/update', (req, res) => {
    try {
        const { username, favorites } = req.body;
        const users = readJSON(FILES.TK);
        const index = users.findIndex(u => u.username === username);
        if (index !== -1) {
            users[index].favorites = favorites;
            writeJSON(FILES.TK, users);
            res.json({ success: true });
        } else {
            res.status(404).json({ success: false });
        }
    } catch (error) {
        console.error('Lỗi cập nhật yêu thích:', error);
        res.status(500).json({ success: false });
    }
});

// ==================== API ADMIN ====================

app.post('/api/admin/login', (req, res) => {
    const { username, password } = req.body;
    const users = readJSON(FILES.TK);
    const admin = users.find(u => u.username === username && u.role === 'admin');
    if (admin && bcrypt.compareSync(password, admin.password)) {
        res.json({ success: true, message: 'Đăng nhập admin thành công!', role: 'admin' });
    } else {
        res.status(401).json({ success: false, message: 'Sai tên đăng nhập hoặc mật khẩu admin!' });
    }
});

app.get('/api/admin/users', (req, res) => {
    const users = readJSON(FILES.TK);
    const safeUsers = users.map(({ password, ...rest }) => rest);
    res.json(safeUsers);
});

app.delete('/api/admin/user/:username', (req, res) => {
    let users = readJSON(FILES.TK);
    users = users.filter(u => u.username !== req.params.username);
    writeJSON(FILES.TK, users);
    res.json({ success: true });
});

app.get('/api/admin/products', (req, res) => {
    res.json(readJSON(FILES.PRODUCTS));
});

app.post('/api/admin/products', (req, res) => {
    writeJSON(FILES.PRODUCTS, req.body);
    res.json({ success: true });
});

app.post('/api/admin/product/add', (req, res) => {
    try {
        const products = readJSON(FILES.PRODUCTS);
        const newProduct = { id: Date.now(), ...req.body, createdAt: new Date().toISOString() };
        products.push(newProduct);
        writeJSON(FILES.PRODUCTS, products);
        res.json({ success: true, message: 'Thêm sản phẩm thành công!', product: newProduct });
    } catch (error) {
        console.error('Lỗi thêm sản phẩm:', error);
        res.status(500).json({ success: false });
    }
});

app.put('/api/admin/product/:id', (req, res) => {
    try {
        const products = readJSON(FILES.PRODUCTS);
        const index = products.findIndex(p => p.id == req.params.id);
        if (index === -1) return res.status(404).json({ success: false });
        products[index] = { ...products[index], ...req.body, updatedAt: new Date().toISOString() };
        writeJSON(FILES.PRODUCTS, products);
        res.json({ success: true, message: 'Cập nhật sản phẩm thành công!' });
    } catch (error) {
        console.error('Lỗi cập nhật sản phẩm:', error);
        res.status(500).json({ success: false });
    }
});

app.delete('/api/admin/product/:id', (req, res) => {
    let products = readJSON(FILES.PRODUCTS);
    const productExists = products.some(p => p.id == req.params.id);
    if (!productExists) return res.status(404).json({ success: false });
    products = products.filter(p => p.id != req.params.id);
    if (writeJSON(FILES.PRODUCTS, products)) {
        res.json({ success: true, message: 'Xóa sản phẩm thành công!' });
    } else {
        res.status(500).json({ success: false });
    }
});

app.get('/api/admin/login-logs', (req, res) => {
    res.json(readJSON(FILES.LOGIN_LOG));
});

app.get('/api/admin/register-logs', (req, res) => {
    res.json(readJSON(FILES.REGISTER_LOG));
});

// ==================== API THANH TOÁN MB BANK ====================

app.post('/webhook-sepay', (req, res) => {
    try {
        const transaction = req.body;
        console.log('📩 [WEBHOOK] Nhận dữ liệu từ SePay:');
        console.log(`   Số tiền: ${transaction.transferAmount}`);
        console.log(`   Nội dung: ${transaction.content}`);
        
        let orderId = null;
        const content = transaction.content || transaction.description || '';
        const fjMatch = content.match(/FJ(\d+)/i);
        
        if (fjMatch) {
            orderId = parseInt(fjMatch[1]);
            console.log(`✅ Tìm thấy mã đơn hàng: ${orderId}`);
        } else {
            console.log(`❌ Không tìm thấy mã đơn hàng trong nội dung: ${content}`);
            return res.json({ success: false, message: 'Không tìm thấy mã đơn hàng' });
        }
        
        const orders = readJSON(FILES.ORDERS);
        console.log(`📋 Đang tìm đơn hàng ${orderId} trong ${orders.length} đơn hàng`);
        
        const orderIndex = orders.findIndex(o => o.id === orderId);
        
        if (orderIndex !== -1) {
            orders[orderIndex].paymentStatus = 'completed';
            orders[orderIndex].status = 'confirmed';
            orders[orderIndex].paidAt = new Date().toISOString();
            orders[orderIndex].transactionId = transaction.referenceCode;
            writeJSON(FILES.ORDERS, orders);
            console.log(`✅ Đã cập nhật orders.json cho đơn hàng ${orderId}`);
            
            const users = readJSON(FILES.TK);
            for (let user of users) {
                if (user.orders) {
                    const userOrderIndex = user.orders.findIndex(o => o.id === orderId);
                    if (userOrderIndex !== -1) {
                        user.orders[userOrderIndex].paymentStatus = 'completed';
                        user.orders[userOrderIndex].status = 'confirmed';
                        user.orders[userOrderIndex].paidAt = new Date().toISOString();
                        user.orders[userOrderIndex].transactionId = transaction.referenceCode;
                        writeJSON(FILES.TK, users);
                        console.log(`✅ Đã cập nhật tk.json cho user ${user.username}`);
                        break;
                    }
                }
            }
            
            sendPaymentNotification(orderId, 'completed', transaction);
            res.json({ success: true, message: 'Đã cập nhật đơn hàng' });
        } else {
            console.log(`❌ KHÔNG tìm thấy đơn hàng ${orderId}`);
            res.json({ success: false, message: 'Không tìm thấy đơn hàng' });
        }
    } catch (error) {
        console.error('❌ Lỗi xử lý webhook:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/payment/status/:orderId', (req, res) => {
    try {
        const { orderId } = req.params;
        const orders = readJSON(FILES.ORDERS);
        const order = orders.find(o => o.id == orderId);
        
        if (order) {
            res.json({ 
                success: true, 
                paid: order.paymentStatus === 'completed',
                status: order.status,
                paymentStatus: order.paymentStatus
            });
        } else {
            res.json({ success: false, paid: false, message: 'Không tìm thấy đơn hàng' });
        }
    } catch (error) {
        console.error('Lỗi kiểm tra thanh toán:', error);
        res.status(500).json({ success: false, paid: false });
    }
});

app.get('/api/payment/qr/:amount/:orderId', (req, res) => {
    const { amount, orderId } = req.params;
    const content = `FJ${orderId}`;
    const qrUrl = `https://img.vietqr.io/image/${SEPAY_CONFIG.BANK_NAME}-${SEPAY_CONFIG.ACCOUNT_NUMBER}-qr_only.png?amount=${amount}&addInfo=${content}&accountName=${encodeURIComponent(SEPAY_CONFIG.ACCOUNT_NAME)}`;
    res.json({ 
        success: true, 
        qrUrl: qrUrl, 
        bankInfo: SEPAY_CONFIG, 
        content: content,
        amount: amount,
        orderId: orderId
    });
});

app.get('/api/debug/orders', (req, res) => {
    const orders = readJSON(FILES.ORDERS);
    res.json({
        total: orders.length,
        orders: orders.map(o => ({ id: o.id, status: o.status, paymentStatus: o.paymentStatus, total: o.total }))
    });
});

// ==================== KHỞI ĐỘNG SERVER ====================

app.use((req, res) => {
    const errorPage = path.join(__dirname, 'public', '404.html');
    if (fs.existsSync(errorPage)) {
        res.status(404).sendFile(errorPage);
    } else {
        res.status(404).json({ success: false, message: 'Không tìm thấy trang!' });
    }
});

app.use((err, req, res, next) => {
    console.error('❌ Lỗi server:', err);
    res.status(500).json({ success: false, message: 'Lỗi server!' });
});

initializeDefaultData();
setInterval(cleanExpiredOTP, 5 * 60 * 1000);

app.listen(PORT, '0.0.0.0', () => {
    console.log('\n' + '='.repeat(60));
    console.log('🚀 SERVER ĐÃ KHỞI ĐỘNG!');
    console.log('='.repeat(60));
    console.log(`📱 Local: http://localhost:${PORT}`);
    console.log(`📱 Network: http://0.0.0.0:${PORT}`);
    console.log(`👔 Nhân viên: http://localhost:${PORT}/nhanvien.html`);
    console.log(`👑 Admin: http://localhost:${PORT}/admin.html`);
    console.log(`🔑 Nhân viên: nhanvien / nhanvien123`);
    console.log(`👑 Admin: admin / admin123`);
    console.log(`👤 User demo: user1 / user123`);
    console.log('-'.repeat(60));
    console.log('💰 Hệ thống thanh toán đã sẵn sàng!');
    console.log(`   Webhook URL: https://your-domain/webhook-sepay`);
    console.log('='.repeat(60) + '\n');
});