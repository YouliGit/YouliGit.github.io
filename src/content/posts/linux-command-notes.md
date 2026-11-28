---
title: Linux 常用命令速查笔记
published: 2026-11-28
description: 把日常运维最常用的 Linux 命令按场景整理成一份速查表：文件与目录、查看与编辑、查找过滤、权限、进程、端口、日志、重定向与管道，每条命令都配了可以直接跑的示例。
tags: [Linux, 命令, 运维, Shell]
category: 学习笔记
slug: linux-command-notes
---

# Linux 常用命令速查笔记

> 刚开始学 Linux 时，命令总是记了又忘。这篇笔记把日常最常用的命令按「做什么」分类整理，每条都配一个小例子，忘了就回来翻一翻。

---

## 一、文件与目录

### 1. cd：切换目录

```bash
cd /var/log          # 进入绝对路径
cd ..                # 回到上一级
cd ~                 # 回到当前用户的家目录
cd -                 # 回到上一次所在的目录
```

### 2. ls：查看目录内容

```bash
ls                   # 列出当前目录
ls /etc              # 列出指定目录
ls -a                # 显示所有文件，包括以 . 开头的隐藏文件
ls -l                # 显示详细信息（权限、属主、大小、时间）
ls -lh               # 详细信息 + 文件大小换算成 K/M/G，更好读
```

`ls -l` 输出的第一列就是权限，例如：

```text
-rw-r--r--  1 root root  1024 Nov 28 10:00 a.txt
drwxr-xr-x  2 root root  4096 Nov 28 10:00 conf/
```

- 第一个字符：`-` 普通文件，`d` 目录，`l` 软链接
- 后面 9 位：属主 / 属组 / 其他人的 `rwx` 权限

### 3. mkdir / touch：创建

```bash
mkdir logs                    # 创建目录
mkdir -p /data/app/logs       # -p 递归创建，父目录不存在也会一并建好
touch a.txt                   # 创建空文件（文件已存在则更新时间戳）
```

### 4. cp：复制

```bash
cp a.txt b.txt                # 复制文件
cp a.txt /tmp/                # 复制到指定目录
cp -r conf conf_bak           # 复制目录必须加 -r（递归）
```

> 记住一条：**复制文件夹要带 `-r`**，否则会报 `omitting directory`。

### 5. mv：移动 / 重命名

```bash
mv a.txt b.txt                # 同一目录下移动 = 重命名
mv a.txt /data/               # 移动到另一个目录
mv conf /data/conf_bak        # 目录也可以直接移动，不需要 -r
```

### 6. rm：删除

```bash
rm a.txt                      # 删除文件
rm -r conf                    # 递归删除目录
rm -rf /data/tmp/*            # 强制递归删除（危险，执行前先 ls 确认路径）
```

> ⚠️ `rm -rf` 没有回收站。删之前先 `ls` 看一眼路径，尤其是带变量或通配符的时候。

---

## 二、查看与编辑文件

### 1. cat：一次性输出全部内容

```bash
cat a.txt                     # 打印整个文件
cat -n a.txt                  # 带行号
```

### 2. head / tail：看头看尾

```bash
head app.log                  # 默认前 10 行
head -n 50 app.log            # 前 50 行
tail app.log                  # 默认后 10 行
tail -n 100 app.log           # 后 100 行
tail -f app.log               # 实时跟踪，日志新增会立刻刷出来
```

> `tail -f` 是排查线上问题的第一命令，配合 `grep` 使用更香：`tail -f app.log | grep ERROR`。

### 3. vi / vim：编辑文件

```bash
vi a.txt
```

常用操作：

| 操作 | 说明 |
|---|---|
| `i` | 进入插入模式 |
| `Esc` | 回到普通模式 |
| `:w` | 保存 |
| `:q` | 退出 |
| `:wq` | 保存并退出 |
| `:q!` | 强制退出不保存 |

---

## 三、查找与过滤

### 1. find：按名字找文件

```bash
find /var/log -name "*.log"           # 在 /var/log 下找所有 .log 文件
find /data -name "*.log" -mtime +7    # 找 7 天以前修改过的日志
find . -type f -size +100M            # 找当前目录下大于 100M 的文件
```

参数含义：

- `/var/log`：从哪个目录开始找
- `-name "*.log"`：文件名匹配规则
- `-type f`：只找普通文件（`d` 是目录）

### 2. grep：按内容找

```bash
grep "error" app.log                  # 找出包含 error 的行
grep -i "error" app.log               # 忽略大小写
grep -n "error" app.log               # 显示行号
grep -c "error" app.log               # 只统计匹配了多少行
grep -l "error" *.log                 # 只列出哪些文件里包含，不打印内容
grep -v "debug" app.log               # 反向过滤：排除包含 debug 的行
```

`grep -l` 在「一堆日志里到底哪个文件出错了」时特别有用。

### 3. 组合使用

```bash
ps -aux | grep nginx                  # 查 nginx 进程
netstat -anptu | grep :80             # 查 80 端口
grep -n "OutOfMemory" app.log         # 定位报错在第几行
```

---

## 四、权限：chmod

Linux 用 9 位表示权限，分三组：属主（u）、属组（g）、其他人（o），每组 `rwx` 对应数字 4 / 2 / 1。

| 数字 | 权限 | 含义 |
|---|---|---|
| `644` | `rw-r--r--` | 普通文件最常用：自己读写，别人只读 |
| `755` | `rwxr-xr-x` | 可执行文件 / 脚本 / 目录最常用 |
| `600` | `rw-------` | 仅属主可读写，比如密钥、配置文件 |
| `777` | `rwxrwxrwx` | 所有人可读写执行，**线上尽量避免** |

```bash
chmod 644 a.txt        # 普通文件
chmod 755 run.sh       # 脚本加执行权限
chmod 600 id_rsa       # 私钥必须 600
chmod +x run.sh        # 等价写法：给所有人加执行权限
chmod -R 755 /data/www # 递归修改目录权限
```

---

## 五、进程与服务

### 1. ps：看进程快照

```bash
ps -aux                       # 查看所有进程
ps -aux | grep nginx          # 只看 nginx 相关进程
```

`ps -aux` 三个参数：

- `-a`：显示所有终端下的进程
- `-u`：以用户为主的格式显示详细信息
- `-x`：显示没有控制终端的进程

### 2. top：动态看资源

```bash
top
```

数据实时刷新，重点看：

- `load average`：1 / 5 / 15 分钟平均负载
- `%CPU`、`%MEM`：哪个进程在吃资源
- 按 `q` 退出

### 3. kill：结束进程

```bash
kill 12345            # 向 PID 12345 发送 TERM 信号（优雅退出）
kill -9 12345         # 强制杀死（进程不响应时再用）
```

### 4. systemctl：管理服务

```bash
systemctl status nginx        # 查看服务状态
systemctl start nginx         # 启动
systemctl stop nginx          # 停止
systemctl restart nginx       # 重启
systemctl enable nginx        # 开机自启
```

> 判断一个服务是否正常，先看 `systemctl status`，再看端口有没有监听。

---

## 六、端口

### 1. netstat：查看端口占用

```bash
netstat -anptu                # 查看所有 TCP / UDP 端口及对应进程
netstat -anptu | grep :80     # 只看 80 端口
```

参数含义：

- `-a`：显示所有已打开的端口
- `-n`：用数字显示地址和端口，不做域名解析（更快）
- `-p`：显示对应的进程 PID 和程序名
- `-t`：只看 TCP
- `-u`：只看 UDP

### 2. lsof：谁占用了端口

```bash
lsof -i :80                   # 查看 80 端口被哪个进程占用
lsof -i :3306                # 查看 MySQL 端口
```

> 端口起不来时，先 `lsof -i :端口` 确认是不是被别的程序占了。

---

## 七、压缩、上传与其他

```bash
rz                            # 从本地上传到服务器（需安装 lrzsz）
sz a.txt                      # 从服务器下载到本地
unzip app.zip                 # 解压 zip
unzip app.zip -d /data/app    # 解压到指定目录
tar -czf logs.tar.gz logs/    # 打包压缩
tar -xzf logs.tar.gz          # 解压 tar.gz
clear                         # 清屏，等价于 Ctrl + L
```

---

## 八、重定向与管道

这四个符号是 Shell 的灵魂：

| 符号 | 作用 | 示例 |
|---|---|---|
| `>` | 输出重定向，**覆盖**目标文件 | `echo hello > a.txt` |
| `>>` | 输出重定向，**追加**到文件末尾 | `echo world >> a.txt` |
| `<` | 输入重定向，从文件读数据 | `mysql -u root -p db < init.sql` |
| `\|` | 管道，把前一个命令的输出交给后一个命令 | `ps -aux \| grep nginx` |

```bash
echo "test" > a.txt           # a.txt 内容变成 test（原内容被覆盖）
echo "more" >> a.txt          # a.txt 变成两行：test / more
ps -aux | grep nginx          # 管道：ps 的输出作为 grep 的输入
grep "error" app.log > err.txt   # 把过滤结果存成文件
```

> 一个经典坑：`>` 会立刻清空文件。`cat a.txt > a.txt` 会把文件清空，因为重定向先于读取执行。

---

## 九、提示符：$ 和 \#

| 提示符 | 含义 |
|---|---|
| `$` | 当前是普通用户 |
| `#` | 当前是 root 用户 |

```bash
[youli@server ~]$ whoami      # 普通用户
[youli@server ~]# whoami      # root 用户（提示符是 #）
```

> 看到 `#` 就说明你现在的每一条命令都有最高权限，`rm -rf` 之前多想一秒。

---

## 十、几个常用排障组合

**1. 服务起不来，按顺序查：**

```bash
systemctl status nginx        # 服务状态和最近日志
lsof -i :80                   # 端口是否被占用
tail -n 100 /var/log/nginx/error.log
```

**2. 磁盘满了，找大文件：**

```bash
df -h                         # 先看哪个分区满了
find / -type f -size +500M 2>/dev/null   # 再找大文件
du -sh /var/log/*             # 看目录占用
```

**3. 实时盯错误日志：**

```bash
tail -f app.log | grep --color=auto -i error
```

---

## 小结

命令不用死记，记住「**做什么 → 用哪个命令**」就够了：

- 找文件用 `find`，找内容用 `grep`
- 看日志用 `tail -f`，看进程用 `ps` / `top`
- 查端口用 `netstat` / `lsof`
- 权限记 `644` 文件、`755` 脚本、`600` 私钥
- 重定向 `>` 覆盖、`>>` 追加、`|` 接力

用得多了，自然就成肌肉记忆了。
