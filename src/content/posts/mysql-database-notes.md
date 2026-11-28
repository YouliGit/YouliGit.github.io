---
title: MySQL 数据库基础笔记：从建表到事务
published: 2026-11-28
description: 一份 MySQL 入门笔记：库表增删改查、六种约束、三大范式、查询与多表连接、事务 ACID 和四种隔离级别，所有语法都配了可以照着敲的示例。
tags: [MySQL, 数据库, SQL, 基础]
category: 学习笔记
slug: mysql-database-notes
---

# MySQL 数据库基础笔记：从建表到事务

> 这篇笔记按「建库建表 → 增删改查 → 约束 → 范式 → 查询 → 连接 → 事务」的顺序整理 MySQL 的基础语法。所有示例都基于下面三张表，可以直接复制到本地数据库里跑。

---

## 〇、先准备示例表

后面所有查询都基于这张学生选课模型：

```sql
CREATE TABLE student (
  sno       INT PRIMARY KEY,          -- 学号
  sname     VARCHAR(20) NOT NULL,     -- 姓名
  sbirthday DATE,                     -- 出生日期
  class     VARCHAR(20)              -- 班级
);

CREATE TABLE course (
  cno     VARCHAR(10) PRIMARY KEY,    -- 课程号
  cname   VARCHAR(50),                -- 课程名
  ccredit INT                        -- 学分
);

CREATE TABLE sc (
  sno    INT,                         -- 学号
  cno    VARCHAR(10),                 -- 课程号
  degree DECIMAL(5,1),                -- 成绩
  PRIMARY KEY (sno, cno)              -- 联合主键：一个学生一门课只有一条记录
);

INSERT INTO student VALUES
  (101, '张三', '2004-03-15', '计算机1班'),
  (102, '李四', '2004-07-22', '计算机1班'),
  (108, '王五', '2003-11-08', '计算机2班');

INSERT INTO course VALUES
  ('1', '数据库', 4),
  ('2', '操作系统', 3),
  ('3', '计算机网络', 3);

INSERT INTO sc VALUES
  (101, '1', 88.5),
  (101, '2', 76.0),
  (102, '1', 92.0),
  (108, '3', 81.0);
```

---

## 一、存储引擎：InnoDB 与 MyISAM

MySQL 的表可以选不同的存储引擎，最常听到的两个：

| 引擎 | 事务 | 行锁 | 外键 | 适用场景 |
|---|---|---|---|---|
| **InnoDB** | 支持 | 支持 | 支持 | 绝大多数业务表（MySQL 5.5 后默认） |
| MyISAM | 不支持 | 表锁 | 不支持 | 只读、以查询为主的旧表 |

> 现在新建表基本无脑用 InnoDB：它是**事务型**引擎，崩溃后能恢复，并发写入也更友好。

查看某张表用的引擎：

```sql
SHOW TABLE STATUS LIKE 'student'\G
```

---

## 二、库与表的基本操作

### 1. 创建

```sql
CREATE DATABASE school;                          -- 创建库
CREATE DATABASE IF NOT EXISTS school
  DEFAULT CHARSET utf8mb4;                       -- 推荐写法：指定字符集

CREATE TABLE student (
  sno   INT PRIMARY KEY,
  sname VARCHAR(20) NOT NULL,
  class VARCHAR(20)
);
```

> 字符集建议统一用 `utf8mb4`，它才是真正完整的 UTF-8（能存 emoji），`utf8` 是 MySQL 的历史遗留，最多 3 字节。

### 2. 查看

```sql
SHOW DATABASES;          -- 查看所有库
SHOW TABLES;             -- 查看当前库的所有表
DESC student;            -- 查看表结构
SHOW CREATE TABLE student\G   -- 查看建表语句（排查问题时很有用）
```

### 3. 选库

```sql
USE school;
```

### 4. 删除

```sql
DROP TABLE student;              -- 删表（结构和数据一起没了）
DROP DATABASE school;            -- 删库（线上操作前一定确认）
TRUNCATE TABLE student;          -- 清空表数据，保留结构，自增归零
```

---

## 三、增删改

### 1. 插入

```sql
-- 指定字段插入（推荐，字段顺序变了也不受影响）
INSERT INTO student (sno, sname, class)
VALUES (103, '赵六', '计算机2班');

-- 不写字段名，必须按建表顺序给全部字段
INSERT INTO student VALUES (104, '钱七', '2004-01-01', '计算机1班');

-- 一次插多条
INSERT INTO course VALUES
  ('4', '数据结构', 4),
  ('5', '算法', 3);
```

> 自增主键（`AUTO_INCREMENT`）不需要手动传值，数据库会自动往下加。

### 2. 删除

```sql
DELETE FROM student WHERE sno = 104;      -- 删除满足条件的行
DELETE FROM sc WHERE degree < 60;         -- 删除不及格记录
```

> `DELETE` 一定要带 `WHERE`。不带条件的 `DELETE FROM student;` 会清空整张表。

### 3. 修改

```sql
UPDATE student
SET class = '计算机3班'
WHERE sno = 103;                          -- 把 103 的班级改掉

UPDATE sc
SET degree = degree + 5
WHERE cno = '1';                          -- 数据库课全体加 5 分
```

---

## 四、六种约束

约束是建表时给字段加的「规则」，用来保证数据正确。可以建表时写，也可以建表后用 `ALTER TABLE` 补：

| 动作 | 语法 | 用途 |
|---|---|---|
| 添加 | `ALTER TABLE 表名 ADD ...` | 给已有表加约束 |
| 修改 | `ALTER TABLE 表名 MODIFY ...` | 改字段类型或重写列定义 |
| 删除 | `ALTER TABLE 表名 DROP ...` | 移除约束 |

### 1. 主键 PRIMARY KEY

主键 = **唯一 + 非空**，一张表只能有一个主键。

```sql
-- 建表时
CREATE TABLE t1 (
  id INT PRIMARY KEY,
  name VARCHAR(20)
);

-- 建表后追加
ALTER TABLE t1 ADD PRIMARY KEY (id);

-- 删除主键
ALTER TABLE t1 DROP PRIMARY KEY;
```

> 注意：**主键没有 `MODIFY` 写法**。想换主键，只能先 `DROP PRIMARY KEY` 再 `ADD PRIMARY KEY (新字段)`，两步之间表会短暂处于无主键状态。

**联合主键**：多列一起当主键，写在建表语句最后。

```sql
CREATE TABLE sc (
  sno    INT,
  cno    VARCHAR(10),
  degree DECIMAL(5,1),
  PRIMARY KEY (sno, cno)     -- 学号 + 课程号 联合唯一
);
```

### 2. 自增 AUTO_INCREMENT

```sql
CREATE TABLE article (
  id    INT PRIMARY KEY AUTO_INCREMENT,
  title VARCHAR(100)
);

INSERT INTO article (title) VALUES ('第一篇');   -- id 自动为 1
INSERT INTO article (title) VALUES ('第二篇');   -- id 自动为 2
```

> 自增列必须是主键或唯一键，且一张表只能有一个。

### 3. 唯一 UNIQUE

唯一约束保证列值不重复，但**允许 NULL**（主键不允许）。

```sql
-- 建表时
CREATE TABLE users (
  id    INT PRIMARY KEY,
  phone VARCHAR(20) UNIQUE
);

-- 建表后追加
ALTER TABLE users ADD UNIQUE (phone);
-- 或者给约束起名字（推荐，方便以后删除）
ALTER TABLE users ADD CONSTRAINT uk_phone UNIQUE (phone);

-- 删除唯一约束（注意删的是索引名）
ALTER TABLE users DROP INDEX uk_phone;

-- 另一种添加方式：MODIFY 重写列定义时带上 UNIQUE
ALTER TABLE users MODIFY phone VARCHAR(20) UNIQUE;
```

> 删除唯一约束用 `DROP INDEX 索引名`，不是 `DROP CONSTRAINT`。约束名没指定时，默认就是字段名。
> `MODIFY` 方式会重写整个列定义，**原列上的其他属性（默认值、注释等）要一起写上**，否则会丢。

### 4. 非空 NOT NULL

```sql
CREATE TABLE users (
  id    INT PRIMARY KEY,
  name  VARCHAR(20) NOT NULL,
  email VARCHAR(50)
);
```

- 加了 `NOT NULL`：插入时必须给值，不能为 NULL
- 不写：默认允许 NULL
- `INSERT` 时如果省略该字段，而字段又没有默认值，就会报错

### 5. 默认值 DEFAULT

```sql
CREATE TABLE users (
  id      INT PRIMARY KEY,
  status  TINYINT DEFAULT 1,        -- 不传就是 1（正常）
  created DATETIME DEFAULT NOW()    -- 不传就是当前时间
);

INSERT INTO users (id) VALUES (1);          -- status = 1
INSERT INTO users (id, status) VALUES (2, 0); -- 传了就用 0
```

### 6. 外键 FOREIGN KEY

外键让两张表产生关联，保证「附表里的值，主表里必须存在」。

```sql
CREATE TABLE sc (
  sno    INT,
  cno    VARCHAR(10),
  degree DECIMAL(5,1),
  PRIMARY KEY (sno, cno),
  FOREIGN KEY (sno) REFERENCES student(sno),
  FOREIGN KEY (cno) REFERENCES course(cno)
);
```

外键的两个效果：

1. **插入受限制**：主表没有的学号，`sc` 表插不进去
2. **删除受限制**：某学生已经被 `sc` 引用，就不能直接删 `student` 里的这行

```sql
DELETE FROM student WHERE sno = 101;
-- 报错：Cannot delete or update a parent row（被 sc 表引用了）
```

> 实际项目里很多团队不用物理外键，改在业务层保证一致性，因为外键在高并发写入时会影响性能。但理解它仍然是数据库基础。

---

## 五、数据库三大设计范式

范式是「怎么拆表才合理」的三条规则，目的是减少冗余、避免更新异常。

### 第一范式（1NF）：字段不可再分

每个字段都是原子值，不能再拆。

| ❌ 不满足 | ✅ 满足 |
|---|---|
| `班级 = "计算机7班 张三"` | `专业 = "计算机"`、`班级 = "7班"`、`姓名 = "张三"` |

### 第二范式（2NF）：非主属性完全依赖主键

在满足 1NF 的前提下，**每个非主键字段都必须依赖整个主键**，而不能只依赖联合主键的一部分。

反例：`sc(sno, cno, degree, cname)`，主键是 `(sno, cno)`。

- `degree` 依赖 `(sno, cno)` —— 一个学生一门课一个成绩 ✅
- `cname` 只依赖 `cno` —— 课程名跟学号无关 ❌

所以 `cname` 应该拆到 `course` 表里，`sc` 只留 `sno / cno / degree`。

### 第三范式（3NF）：消除传递依赖

在满足 2NF 的前提下，非主属性之间不能互相决定。

反例：`student(sno, sname, class, class_teacher)`。

```text
sno → class → class_teacher
```

学号决定班级，班级决定班主任，班主任「绕了一层」依赖学号，这就是传递依赖。应该拆成：

```sql
student(sno, sname, class)
class_info(class, class_teacher)
```

> 一句话总结：**1NF 字段不拆，2NF 不依赖部分主键，3NF 不绕弯依赖**。

---

## 六、查询

### 1. 查指定字段

```sql
SELECT sno, sname FROM student;      -- 只查两列
SELECT * FROM student;               -- 查所有列（生产环境尽量别用 *）
```

### 2. 去重 DISTINCT

```sql
SELECT DISTINCT class FROM student;  -- 有哪些班级（重复的只显示一次）
```

### 3. 条件过滤 WHERE

```sql
-- 区间：两种写法等价
SELECT * FROM sc WHERE degree BETWEEN 60 AND 90;
SELECT * FROM sc WHERE degree >= 60 AND degree <= 90;

-- IN：等于其中任意一个
SELECT * FROM student WHERE sno IN (101, 102, 108);

-- 不同字段的「或」
SELECT * FROM student WHERE class = '计算机1班' OR class = '计算机2班';

-- 模糊匹配：% 代表任意多个字符，_ 代表一个字符
SELECT * FROM student WHERE sname LIKE '张%';    -- 姓张
SELECT * FROM course WHERE cname LIKE '%网络%';  -- 名字里带「网络」
```

### 4. 排序 ORDER BY

```sql
SELECT * FROM sc ORDER BY degree DESC;              -- 降序
SELECT * FROM sc ORDER BY degree ASC;               -- 升序（默认就是 ASC，可省略）
SELECT * FROM sc ORDER BY cno ASC, degree DESC;     -- 先按课程升序，同课程内按成绩降序
```

### 5. 统计 COUNT

```sql
SELECT COUNT(*) FROM student;                        -- 学生总数
SELECT COUNT(*) FROM sc WHERE degree >= 60;          -- 及格记录数
SELECT COUNT(DISTINCT sno) FROM sc;                  -- 有多少个学生选了课
```

### 6. 最值：子查询与排序两种写法

查最高分是谁、多少分：

```sql
-- 写法一：子查询
SELECT sno, degree
FROM sc
WHERE degree = (SELECT MAX(degree) FROM sc);

-- 写法二：排序 + LIMIT
SELECT sno, degree
FROM sc
ORDER BY degree DESC
LIMIT 0, 1;          -- 从第 0 条开始，取 1 条
```

`LIMIT offset, count` 的 `offset` 从 0 开始，所以 `LIMIT 0,1` 是第一条，`LIMIT 5,10` 是跳过前 5 条取 10 条。

### 7. 聚合与分组 GROUP BY

```sql
-- 全体平均分
SELECT AVG(degree) FROM sc;

-- 每门课的平均分：先按 cno 分组，再算每组平均
SELECT cno, AVG(degree) AS avg_degree
FROM sc
GROUP BY cno;

-- 每个学生的总分、平均分、最高分
SELECT sno,
       SUM(degree) AS total,
       AVG(degree) AS avg_score,
       MAX(degree) AS max_score
FROM sc
GROUP BY sno;
```

> 规则：`SELECT` 里出现的非聚合字段，必须出现在 `GROUP BY` 里。

### 8. HAVING：分组后的过滤

`WHERE` 过滤的是「行」，`HAVING` 过滤的是「分组」。

```sql
-- 平均分大于 80 的课程
SELECT cno, AVG(degree) AS avg_degree
FROM sc
GROUP BY cno
HAVING AVG(degree) > 80;

-- 至少 2 人选、且课程号以 3 开头的课程平均分
SELECT cno, AVG(degree) AS avg_degree
FROM sc
GROUP BY cno
HAVING COUNT(*) >= 2 AND cno LIKE '3%';
```

执行顺序可以记成：

```text
FROM → WHERE → GROUP BY → HAVING → SELECT → ORDER BY → LIMIT
```

### 9. 子查询：IN 的用法

「先查出计算机1班的学号，再查这些学生的成绩」：

```sql
SELECT *
FROM sc
WHERE sno IN (
  SELECT sno FROM student WHERE class = '计算机1班'
);
```

`IN` 的作用就是把子查询得到的一批学号，拿去和 `sc.sno` 逐条匹配。

### 10. 多表查询

**两张表**：查所有学生的姓名、课程号、成绩。

```sql
SELECT s.sname, sc.cno, sc.degree
FROM student s, sc
WHERE s.sno = sc.sno;
```

`WHERE s.sno = sc.sno` 就是关联条件，没有它就会变成笛卡尔积（3 个学生 × 4 条成绩 = 12 行）。

**三张表**：再加上课程名。

```sql
SELECT s.sname, c.cname, sc.degree
FROM student s, sc, course c
WHERE s.sno = sc.sno
  AND sc.cno = c.cno;
```

**同表自连接**：查和 101、108 同年出生的学生。

```sql
SELECT sno, sname, sbirthday
FROM student
WHERE YEAR(sbirthday) IN (
  SELECT YEAR(sbirthday)
  FROM student
  WHERE sno IN (101, 108)
);
```

### 11. 集合运算：UNION

`UNION` 把两个查询结果上下拼起来，并自动去重；`UNION ALL` 不去重、更快。

```sql
SELECT sname FROM student WHERE class = '计算机1班'
UNION
SELECT sname FROM student WHERE class = '计算机2班';
```

### 12. ANY / ALL

```sql
-- 比任意一个都大（> 最小值即可）
SELECT * FROM sc WHERE degree > ANY (SELECT degree FROM sc WHERE cno = '1');

-- 比所有都大（> 最大值）
SELECT * FROM sc WHERE degree > ALL (SELECT degree FROM sc WHERE cno = '1');
```

---

## 七、连接查询 JOIN

### 1. 内连接 INNER JOIN：交集

只保留两张表都能匹配上的行。

```sql
SELECT s.sname, sc.cno, sc.degree
FROM student s
INNER JOIN sc ON s.sno = sc.sno;
```

`JOIN` 默认就是 `INNER JOIN`，`ON` 后面写关联条件。上面的写法和第六节的「逗号 + WHERE」完全等价，只是 JOIN 写法更清晰。

### 2. 左连接 LEFT JOIN：左表全保留

左表每一行都保留，右表匹配不上就补 `NULL`。

```sql
-- 所有学生，包括没选课的（选课字段显示 NULL）
SELECT s.sno, s.sname, sc.cno, sc.degree
FROM student s
LEFT JOIN sc ON s.sno = sc.sno;
```

结果里如果某个学生没有选课记录，`cno` 和 `degree` 就是 `NULL`——用这个特性可以找「没选课的学生」：

```sql
SELECT s.sno, s.sname
FROM student s
LEFT JOIN sc ON s.sno = sc.sno
WHERE sc.sno IS NULL;
```

### 3. 右连接 RIGHT JOIN：右表全保留

```sql
SELECT s.sname, sc.cno
FROM student s
RIGHT JOIN sc ON s.sno = sc.sno;
```

右连接基本都可以改写成左连接，实际用得少。

### 4. 全连接 FULL JOIN

MySQL **不直接支持** `FULL JOIN`，用 `UNION` 模拟：

```sql
SELECT s.sname, sc.cno FROM student s LEFT JOIN sc ON s.sno = sc.sno
UNION
SELECT s.sname, sc.cno FROM student s RIGHT JOIN sc ON s.sno = sc.sno;
```

---

## 八、事务

事务 = 一组要么全部成功、要么全部失败的 SQL。

### 1. 自动提交

```sql
SELECT @@autocommit;      -- 1 = 自动提交开启（默认），0 = 关闭
SET autocommit = 0;       -- 关闭自动提交，之后的语句需要手动 COMMIT
```

> 注意方向：`autocommit = 1` 表示**开启**自动提交，每条 SQL 执行完立刻生效；设成 `0` 才是关闭，进入手动事务模式。

### 2. 手动控制事务

```sql
START TRANSACTION;        -- 开启事务（也可以写 BEGIN）

UPDATE account SET balance = balance - 100 WHERE id = 1;
UPDATE account SET balance = balance + 100 WHERE id = 2;

COMMIT;                   -- 提交：两条一起生效，之后无法撤销
-- 或者
ROLLBACK;                 -- 回滚：两条都不生效，回到事务开始前
```

经典例子：转账。扣钱和加钱必须同时成功，中间任何一步失败都要 `ROLLBACK`，否则钱就凭空消失了。

```sql
START TRANSACTION;
UPDATE account SET balance = balance - 100 WHERE id = 1;
-- 此时如果程序崩溃 / 报错
ROLLBACK;                 -- 扣的钱回到原样
```

### 3. ACID 四大特性

| 特性 | 含义 |
|---|---|
| **A 原子性**（Atomicity） | 事务是最小单位，不可再分，要么全做要么全不做 |
| **C 一致性**（Consistency） | 事务前后数据都满足业务规则，比如转账前后总金额不变 |
| **I 隔离性**（Isolation） | 并发事务之间互不干扰 |
| **D 持久性**（Durability） | 一旦提交，数据就落盘，宕机也不丢 |

实现上：原子性靠 undo log，持久性靠 redo log，隔离性靠锁和 MVCC。

---

## 九、隔离级别

并发事务会带来三类问题：

| 问题 | 现象 |
|---|---|
| **脏读** | A 读到 B 还没提交的数据，B 回滚后 A 读的就是假的 |
| **不可重复读** | A 事务内两次读同一行，结果不一样（因为 B 提交了修改） |
| **幻读** | A 事务内两次查同一范围，第二次多出了 B 新插入的行 |

四种隔离级别从低到高：

| 级别 | 脏读 | 不可重复读 | 幻读 | 说明 |
|---|---|---|---|---|
| `READ UNCOMMITTED` | ✅ 会 | ✅ 会 | ✅ 会 | 读未提交，几乎不用 |
| `READ COMMITTED` | ❌ 不会 | ✅ 会 | ✅ 会 | 读已提交，Oracle / PostgreSQL 默认 |
| `REPEATABLE READ` | ❌ | ❌ | ⚠️ 基本不会 | **MySQL 默认**，InnoDB 用间隙锁缓解幻读 |
| `SERIALIZABLE` | ❌ | ❌ | ❌ | 串行执行，最安全但性能最差 |

```sql
-- 查看当前隔离级别
SELECT @@transaction_isolation;

-- 修改会话隔离级别
SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED;

-- 修改全局（影响新连接）
SET GLOBAL TRANSACTION ISOLATION LEVEL REPEATABLE READ;
```

> 记住两点就够：**MySQL 默认是可重复读（REPEATABLE READ）**；隔离级别越高，一致性越强、并发性能越差。

---

## 十、常用函数

### 1. DATEDIFF：算日期差

```sql
SELECT DATEDIFF('2026-11-28', '2026-11-01');    -- 27（前面的减后面的）

-- 查出生日期相差 1 天的学生
SELECT * FROM student
WHERE DATEDIFF(sbirthday, '2004-03-14') = 1;
```

### 2. 其他常用

```sql
SELECT NOW();                      -- 当前日期时间：2026-11-28 20:00:00
SELECT CURDATE();                  -- 当前日期：2026-11-28
SELECT YEAR('2004-03-15');         -- 2004
SELECT MAX(degree), MIN(degree) FROM sc;   -- 最高分 / 最低分
SELECT ROUND(AVG(degree), 2) FROM sc;      -- 平均分保留两位小数
SELECT CONCAT(sname, '-', class) FROM student;  -- 字符串拼接
SELECT IFNULL(degree, 0) FROM sc;  -- NULL 转成 0
```

---

## 小结

| 主题 | 关键点 |
|---|---|
| 建表 | 字段类型 + 约束一起想清楚，主键必备 |
| 约束 | 主键唯一非空、唯一可空、外键管引用 |
| 范式 | 1NF 不拆字段、2NF 不依赖部分主键、3NF 不绕弯 |
| 查询 | `WHERE` 过滤行、`GROUP BY` 分组、`HAVING` 过滤组 |
| 连接 | 内连接取交集、左连接保左表、MySQL 没有 FULL JOIN |
| 事务 | `START TRANSACTION` / `COMMIT` / `ROLLBACK`，ACID 保正确 |
| 隔离 | MySQL 默认 REPEATABLE READ，级别越高越安全也越慢 |

数据库的语法不难，难的是「想清楚表怎么设计、查询怎么组合」。多写几条 SQL，自然就顺了。
