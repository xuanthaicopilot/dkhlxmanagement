using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Xml;

namespace DKHLX.Web.Api;

public static partial class Management
{
    private const string RevenueExcelMime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private const string SheetNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

    private static List<object?[]> RevenueExportRows(RevenueReport r)
    {
        List<object?[]> rows =
        [
            ["Báo cáo doanh thu và lợi nhuận quản trị", r.From.ToString("yyyy-MM-dd"), r.To.ToString("yyyy-MM-dd"), r.Bucket],
            ["Kỳ theo giờ Việt Nam; ngày kết thúc được tính vào kỳ."],
            ["Theo ghi danh: hồ sơ theo ngày tạo, tiền đến hết kỳ, thỏa thuận/giá gốc/người phụ trách hiện tại."],
            ["Phải thu/còn phải thu: học phí, không tính hồ sơ đã hủy; tiền đối tác thu chỉ dùng đối chiếu công nợ."],
            ["Lợi nhuận quản trị = thu ròng của DKHLX - giá gốc - chi phí khác đã ghi trên thỏa thuận. Ô trống nếu chưa đủ chi phí."],
            ["Dòng tiền theo ngày giao dịch: gồm cả hồ sơ cũ, không trừ lại giá gốc. Người ghi lấy từ sổ giao dịch, không phải người phụ trách."],
            ["Phạm vi", "Nhóm", "Ghi danh", "Đã hủy", "Phải thu (VND)", "Đã thu DKHLX (VND)", "Hoàn DKHLX (VND)",
                "Thu ròng DKHLX (VND)", "Tiền ròng đối tác (VND)", "Giá gốc đã biết (VND)", "Chi phí khác đã biết (VND)",
                "Thiếu giá gốc (hồ sơ)", "Thiếu chi phí khác (hồ sơ)", "Lợi nhuận tạm tính (VND)", "Còn phải thu (VND)", "Giao dịch"]
        ];
        void AddRevenue(string scope, string label, RevenueAmounts x) =>
            rows.Add([scope, label, x.Enrolled, x.Cancelled, x.Due, x.Receipts, x.Refunds, x.Net, x.PartnerNet,
                x.KnownCost, x.OtherCost, x.MissingCost, x.MissingOtherCost, x.Profit, x.Outstanding]);
        void AddCash(string scope, string key, RevenueCash x) =>
            rows.Add([scope, key, null, null, null, x.Receipts, x.Refunds, x.Net, x.PartnerNet,
                null, null, null, null, null, null, x.Transactions]);
        AddRevenue("Ghi danh", "Tổng", r.Totals);
        foreach (var x in r.ByDate) AddRevenue("Ghi danh / Thời gian", x.Label, x.Amounts);
        foreach (var x in r.ByOwner) AddRevenue("Ghi danh / Phụ trách", x.Label, x.Amounts);
        foreach (var x in r.ByService) AddRevenue("Ghi danh / Dịch vụ", x.Label, x.Amounts);
        AddCash("Dòng tiền", "Tổng", r.Cash);
        foreach (var x in r.CashByDate) AddCash("Dòng tiền / Thời gian", x.Label, x.Amounts);
        foreach (var x in r.CashByOwner) AddCash("Dòng tiền / Phụ trách", x.Label, x.Amounts);
        foreach (var x in r.CashByService) AddCash("Dòng tiền / Dịch vụ", x.Label, x.Amounts);
        foreach (var x in r.CashByActor) AddCash("Dòng tiền / Người ghi", x.Label, x.Amounts);
        return rows;
    }

    private static IResult RevenueFile(List<object?[]> rows, bool xlsx)
    {
        if (!xlsx)
        {
            static string CsvCell(object? value)
            {
                if (value is null) return "";
                if (value is int or long) return Convert.ToString(value, CultureInfo.InvariantCulture)!;
                var s = (string)value;
                if (s.TrimStart().FirstOrDefault() is '=' or '+' or '-' or '@' || s.StartsWith('\t') || s.StartsWith('\r'))
                    s = "'" + s;
                return "\"" + s.Replace("\"", "\"\"") + "\"";
            }
            var content = string.Join("\r\n", rows.Select(row => string.Join(',', row.Select(CsvCell))));
            return Results.File(Encoding.UTF8.GetBytes("\uFEFF" + content), "text/csv; charset=utf-8", "doanh-thu-loi-nhuan.csv");
        }
        // A single Excel worksheet with inline strings; no dependencies, formulas or external relations.
        using var bytes = new MemoryStream();
        using (var zip = new ZipArchive(bytes, ZipArchiveMode.Create, leaveOpen: true))
        {
            void Part(string path, string content)
            {
                using var writer = new StreamWriter(zip.CreateEntry(path).Open(), new UTF8Encoding(false));
                writer.Write(content);
            }
            Part("[Content_Types].xml", """
                <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
                  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
                  <Default Extension="xml" ContentType="application/xml"/>
                  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
                  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
                </Types>
                """);
            Part("_rels/.rels", """
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
                </Relationships>
                """);
            Part("xl/workbook.xml", """
                <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
                    xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
                  <sheets><sheet name="Doanh thu" sheetId="1" r:id="rId1"/></sheets>
                </workbook>
                """);
            Part("xl/_rels/workbook.xml.rels", """
                <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
                  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
                </Relationships>
                """);
            using var sheet = zip.CreateEntry("xl/worksheets/sheet1.xml").Open();
            using var xml = XmlWriter.Create(sheet, new XmlWriterSettings { Encoding = new UTF8Encoding(false) });
            xml.WriteStartDocument();
            xml.WriteStartElement("worksheet", SheetNs);
            xml.WriteStartElement("sheetData", SheetNs);
            for (var r = 0; r < rows.Count; r++)
            {
                var rowNumber = (r + 1).ToString(CultureInfo.InvariantCulture);
                xml.WriteStartElement("row", SheetNs);
                xml.WriteAttributeString("r", rowNumber);
                for (var c = 0; c < rows[r].Length; c++)
                {
                    var value = rows[r][c];
                    if (value is null) continue;
                    xml.WriteStartElement("c", SheetNs);
                    xml.WriteAttributeString("r", (char)('A' + c) + rowNumber);
                    if (value is long or int)
                    {
                        xml.WriteAttributeString("t", "n");
                        xml.WriteElementString("v", SheetNs, Convert.ToString(value, CultureInfo.InvariantCulture));
                    }
                    else
                    {
                        xml.WriteAttributeString("t", "inlineStr");
                        xml.WriteStartElement("is", SheetNs);
                        var safe = string.Concat(((string)value).EnumerateRunes()
                            .Where(rune => rune.Value > 0xFFFF || XmlConvert.IsXmlChar((char)rune.Value)).Select(rune => rune.ToString()));
                        xml.WriteElementString("t", SheetNs, safe);
                        xml.WriteEndElement();
                    }
                    xml.WriteEndElement();
                }
                xml.WriteEndElement();
            }
            xml.WriteEndDocument();
        }
        return Results.File(bytes.ToArray(), RevenueExcelMime, "doanh-thu-loi-nhuan.xlsx");
    }
}
